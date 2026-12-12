-- Render alone claims production tickets. The existing Supabase tick still runs #298.
alter table private.doug_worker_runs drop constraint doug_worker_runs_mode_check;
alter table private.doug_worker_runs add constraint doug_worker_runs_mode_check
  check (mode in ('pilot','scheduled','launcher'));

create or replace function public.doug_worker_scheduled_tick(p_key text,p_mode text,p_dispatch boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 ticket private.doug_worker_tickets;
 result text:='idle';
 run_id bigint;
 reviewed integer:=0;
 pending record;
 claimed jsonb:=null;
 approval uuid;
begin
 if p_mode='launcher' then
   if not coalesce(p_key ~ '^[A-Za-z0-9_-]{43}$' and exists(
      select 1 from vault.decrypted_secrets where name='doug_worker_render_key' and decrypted_secret=p_key),false)
     then return null; end if;
 elsif p_mode is null or p_mode not in ('pilot','scheduled') or not private.doug_worker_cron_key_ok(p_key) then
   return null;
 end if;
 if not pg_try_advisory_xact_lock(hashtext('doug-worker-scheduled-tick')) then return jsonb_build_object('status','busy'); end if;

 if p_mode='pilot' then
   select * into ticket from private.doug_worker_tickets where source_event='supabase-launcher-pilot-329' and state='queued'
     for update skip locked;
   if ticket.id is null then return jsonb_build_object('status','pilot_already_ran'); end if;
 elsif (select enabled from private.doug_worker_launcher_settings where singleton) is not true then
   return jsonb_build_object('status','off');
 elsif p_mode='launcher' then
   update private.doug_worker_tickets t
      set state=case when a.decision='NO' then 'declined' else 'blocked' end,
          progress=case when a.decision='NO' then 'Owner declined.' else 'Approval expired.' end,updated_at=now()
     from private.doug_approvals a where t.state='awaiting_approval' and t.approval_id=a.id
     and (a.decision='NO' or (a.decision is null and a.expires_at<=now()));
   select t.* into ticket from private.doug_worker_tickets t
   where t.state='queued' or (t.state='running' and t.lease_until<=now()) or
     (t.state='awaiting_approval' and exists(select from private.doug_approvals a join private.doug_approval_continuations c
       on c.approval_id=a.id where a.id=t.approval_id and a.decision='YES' and c.completed_at is null
       and (c.lease_until is null or c.lease_until<=now())))
   order by t.created_at,t.id limit 1 for update skip locked;
 end if;

 if ticket.id is not null then
   update private.doug_worker_tickets set state='running',attempts=attempts+1,lease=gen_random_uuid(),
      lease_until=now()+interval '10 minutes',updated_at=now() where id=ticket.id;
   begin
     if ticket.source_event='supabase-launcher-pilot-329' then
       if (select count(*) from private.prephub_instagram_pilot_contacts where contact_id in ('391446899','1410084545'))<>2
           or to_regprocedure('public.doug_approval_create(text,text,text,text,text)') is null then
         raise exception 'Pilot scope or approvals unavailable';
       end if;
       perform count(*) from private.doug_instagram_pilot();
       result:='completed';
       update private.doug_worker_tickets set evidence='Verified two pilot IDs, read live PREPHUB eligibility, and confirmed #319. No contact messages.',
          progress='Read-only pilot verified.' where id=ticket.id;
     elsif lower(ticket.request)='refresh pilot prephub crm summary' then
       if ticket.approval_id is null then
         approval:=(public.doug_approval_create('launcher-'||ticket.lane,ticket.id::text,'release_business_feature',
           'Refresh the private PREPHUB summaries for the two Instagram pilot contacts?','routine')->>'id')::uuid;
         update private.doug_worker_tickets set approval_id=approval,progress='Waiting for the owner in #319.' where id=ticket.id;
         result:='awaiting_approval';
       else
         perform private.prephub_refresh_instagram_pilot_summaries();
         update private.doug_approval_continuations set claimed_at=now(),completed_at=now(),outcome='completed'
           where approval_id=ticket.approval_id and completed_at is null;
         update private.doug_worker_tickets set evidence='Pilot-only PREPHUB summary function completed. No contact messages.' where id=ticket.id;
         result:='completed';
       end if;
     else
       result:='blocked';
       update private.doug_worker_tickets set progress='No registered Supabase handler for this ticket.' where id=ticket.id;
     end if;
   exception when others then
     result:='blocked';
     update private.doug_worker_tickets set progress='Registered handler failed ('||sqlstate||').' where id=ticket.id;
   end;
   update private.doug_worker_tickets set state=result,lease=null,lease_until=null,updated_at=now() where id=ticket.id;
 end if;

 if p_mode='scheduled' then
   update private.doug_instagram_nudge_queue set state='uncertain',updated_at=now()
   where state='sending' and updated_at<now()-interval '10 minutes';

   insert into private.doug_instagram_nudge_queue(event_key,contact_id,kind,due_at)
   select 'score:'||p.contact_id||':'||extract(epoch from p.last_link)::bigint,p.contact_id,'score',p.last_link+interval '1 minute'
   from private.doug_instagram_pilot() p where p.last_link is not null and not p.has_reported_score
      and p.last_link<=now()-interval '1 minute' and p.last_link>=now()-interval '2 days'
      and (p.score is null or p.score=0)
   union all
   select 'registered:'||reg.id,p.contact_id,'registered',coalesce(
     nullif(to_jsonb(reg)->>'registered_at','')::timestamptz,nullif(to_jsonb(reg)->>'created_at','')::timestamptz)+interval '1 minute'
   from private.doug_instagram_pilot() p join public.webinar_registrations reg on reg.lead_id=p.lead_id
   where coalesce(nullif(to_jsonb(reg)->>'registered_at','')::timestamptz,
     nullif(to_jsonb(reg)->>'created_at','')::timestamptz) between now()-interval '2 days' and now()-interval '1 minute'
   union all
   select 'check-in:'||j.id,p.contact_id,'check-in',j.due_at
   from private.doug_instagram_pilot() p join public.prephub_followup_jobs j on j.lead_id=p.lead_id
   where j.evidence->>'contact_id'=p.contact_id and j.step_key like 'dot-follow-up:%' and j.status='pending'
     and not coalesce(j.admin_paused,false)
     and j.due_at between now()-interval '2 days' and now()
   on conflict(event_key) do nothing;

   update private.doug_instagram_nudge_queue q set state=case when a.decision='YES' then 'manual_review' else 'declined' end,updated_at=now()
     from private.doug_approvals a where q.approval_id=a.id and q.state='review' and (a.decision is not null or a.expires_at<=now());
   update private.doug_approval_continuations c set claimed_at=now(),completed_at=now(),outcome='completed'
     from private.doug_instagram_nudge_queue q where q.approval_id=c.approval_id and q.state='manual_review' and c.completed_at is null;

   for pending in select q.event_key,q.contact_id,q.kind,c.ig_username
       from private.doug_instagram_nudge_queue q
       join private.doug_instagram_pilot() p on p.contact_id=q.contact_id
       join private.prephub_instagram_pilot_contacts c on c.contact_id=p.contact_id
       where q.state='pending' and q.due_at<=now()
         and (p.last_inbound is null or p.last_inbound+interval '24 hours'<=now())
       order by q.due_at limit 6
   loop
     approval:=(public.doug_approval_create('instagram-pilot',pending.event_key,'release_business_feature',
       format('Review the %s follow-up for @%s manually? The 24-hour DM window has closed.',pending.kind,pending.ig_username),
       'routine')->>'id')::uuid;
     update private.doug_instagram_nudge_queue set approval_id=approval,state='review',updated_at=now()
       where event_key=pending.event_key;
     reviewed:=reviewed+1;
   end loop;

   if p_dispatch is true then
     select q.event_key,q.contact_id,q.kind,p.last_inbound+interval '24 hours' as expires into pending
     from private.doug_instagram_nudge_queue q join private.doug_instagram_pilot() p on p.contact_id=q.contact_id
     where q.state='pending' and q.due_at<=now() and p.last_inbound<=now()
       and p.last_inbound+interval '24 hours'>now()+interval '1 minute'
       and (q.kind<>'score' or not p.has_reported_score and (p.score is null or p.score=0))
       and not exists(select from private.doug_instagram_nudge_queue prior where prior.contact_id=q.contact_id
         and prior.state in ('sending','sent','uncertain') and prior.updated_at>now()-interval '24 hours')
     order by q.due_at,q.event_key limit 1 for update of q skip locked;
     if found then
       update private.doug_instagram_nudge_queue set state='sending',updated_at=now() where event_key=pending.event_key;
       claimed:=to_jsonb(pending);
     end if;
   end if;
 end if;

 insert into private.doug_worker_runs(mode,ticket_id,result,nudges_reviewed,dispatch_configured)
 values(p_mode,ticket.id,result,reviewed,coalesce(p_dispatch,false)) returning id into run_id;
 return jsonb_build_object('status',result,'run_id',run_id,'ticket_id',ticket.id,'reviews',reviewed,'nudge',claimed);
end;
$$;

