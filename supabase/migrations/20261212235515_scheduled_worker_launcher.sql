-- Apply after the Business Alerts and Shared Approvals migrations.
create table private.doug_worker_launcher_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into private.doug_worker_launcher_settings default values;

create table private.doug_worker_tickets (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('lifestyle', 'sms', 'voice')),
  source_event text not null check (source_event ~ '^[A-Za-z0-9:_-]{1,100}$'),
  lane text not null check (lane in ('mason', 'nova', 'iris', 'dex', 'ledger', 'gate')),
  request text not null check (char_length(request) between 1 and 2000),
  state text not null default 'queued' check (state in
    ('queued', 'running', 'awaiting_approval', 'completed', 'blocked', 'failed', 'declined')),
  attempts integer not null default 0,
  lease uuid,
  lease_until timestamptz,
  approval_id uuid references private.doug_approvals(id),
  progress text,
  evidence text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_event)
);
create index doug_worker_tickets_open on private.doug_worker_tickets(lane, created_at)
  where state in ('queued', 'running', 'awaiting_approval');

alter table private.doug_worker_launcher_settings enable row level security;
alter table private.doug_worker_tickets enable row level security;
revoke all on private.doug_worker_launcher_settings, private.doug_worker_tickets
  from public, anon, authenticated, service_role;

create function private.doug_worker_ticket_intake(
  p_source text, p_event text, p_lane text, p_request text
) returns uuid language plpgsql set search_path = '' as $$
declare ticket private.doug_worker_tickets;
begin
  insert into private.doug_worker_tickets(source, source_event, lane, request)
    values (p_source, p_event, p_lane, btrim(p_request))
    on conflict (source, source_event) do nothing returning * into ticket;
  if ticket.id is null then
    select * into strict ticket from private.doug_worker_tickets
      where source = p_source and source_event = p_event;
    if (ticket.lane, ticket.request) is distinct from (p_lane, btrim(p_request))
      then raise exception 'Source event is bound to a different task' using errcode = '23505'; end if;
  end if;
  return ticket.id;
end;
$$;

create function public.doug_worker_ticket_submit(p_event text, p_request text, p_lane text default 'gate')
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.manager_members where user_id = auth.uid() and role = 'owner' and active)
    then raise exception 'Owner access required' using errcode = '42501'; end if;
  return private.doug_worker_ticket_intake('lifestyle', p_event, p_lane, p_request);
end;
$$;

create function public.doug_worker_ticket_verified_intake(p_source text, p_event text, p_request text, p_lane text default 'gate')
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  -- Call only after the channel adapter validates the owner and provider event.
  if p_source not in ('lifestyle', 'sms', 'voice') or p_source is null
    then raise exception 'Invalid verified source' using errcode = '22023'; end if;
  if p_source = 'sms' and p_event !~* '^SM[0-9a-f]{32}$'
    then raise exception 'Invalid provider event ID' using errcode = '22023'; end if;
  return private.doug_worker_ticket_intake(p_source, p_event, p_lane, p_request);
end;
$$;

create function public.doug_worker_ticket_verified_list()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(recent order by recent.created_at desc), '[]'::jsonb)
  from (
    select id, source, lane, request, state, progress, evidence, approval_id, created_at, updated_at
    from private.doug_worker_tickets order by created_at desc limit 100
  ) recent;
$$;

create function public.doug_worker_ticket_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.manager_members where user_id = auth.uid() and role = 'owner' and active)
    then raise exception 'Owner access required' using errcode = '42501'; end if;
  return public.doug_worker_ticket_verified_list();
end;
$$;

create function public.doug_worker_ticket_claim(p_lane text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ticket private.doug_worker_tickets; continuation text;
begin
  if (select enabled from private.doug_worker_launcher_settings) is not true then return null; end if;
  -- One active job per worker lane. The row and advisory locks are held only for this transaction.
  if not pg_try_advisory_xact_lock(hashtext('doug-worker-launcher:' || p_lane)) then return null; end if;
  if exists (select 1 from private.doug_worker_tickets
      where lane = p_lane and state = 'running' and lease_until > now()) then return null; end if;

  update private.doug_worker_tickets set state = 'failed', progress = 'Worker stopped responding twice.',
    lease = null, lease_until = null, updated_at = now()
    where lane = p_lane and state = 'running' and lease_until <= now() and attempts >= 2;

  update private.doug_worker_tickets t set state = case when a.decision = 'NO' then 'declined' else 'blocked' end,
    progress = case when a.decision = 'NO' then 'Owner declined.' else 'Approval expired.' end, updated_at = now()
    from private.doug_approvals a where t.lane = p_lane and t.state = 'awaiting_approval' and t.approval_id = a.id
      and (a.decision = 'NO' or (a.decision is null and a.expires_at <= now()));

  select t.* into ticket
    from private.doug_worker_tickets t
    where t.lane = p_lane and (
      t.state = 'queued' or (t.state = 'running' and t.lease_until <= now()) or
      (t.state = 'awaiting_approval' and exists (
        select 1 from private.doug_approval_continuations c
        join private.doug_approvals a on a.id = c.approval_id
        where c.approval_id = t.approval_id and c.completed_at is null and (c.lease_until is null or c.lease_until <= now())
          and a.decision = 'YES' and a.worker = 'launcher-' || p_lane and a.task_key = t.id::text
      )))
    order by t.created_at limit 1 for update skip locked;
  if ticket.id is null then return null; end if;

  if ticket.state = 'awaiting_approval' then
    update private.doug_approval_continuations set claimed_at = now(), completed_at = now(), outcome = 'completed'
      where approval_id = ticket.approval_id and completed_at is null and (lease_until is null or lease_until <= now());
    if not found then return null; end if;
  end if;
  if ticket.approval_id is not null then continuation := 'doug-approval:' || ticket.approval_id || ':continue'; end if;

  update private.doug_worker_tickets set state = 'running', lease = gen_random_uuid(),
    lease_until = now() + interval '15 minutes', updated_at = now(),
    attempts = case when ticket.state = 'awaiting_approval' then 1 else attempts + 1 end
    where id = ticket.id returning * into ticket;
  return jsonb_build_object('id', ticket.id, 'request', ticket.request, 'lane', ticket.lane,
    'event_key', 'launcher:' || ticket.id, 'approval_event_key', continuation, 'progress', ticket.progress,
    'lease', ticket.lease, 'lease_until', ticket.lease_until);
end;
$$;

create function public.doug_worker_ticket_report(
  p_lane text, p_id uuid, p_lease uuid, p_outcome text, p_detail text, p_evidence text default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare ticket private.doug_worker_tickets; request_id uuid;
begin
  if (select enabled from private.doug_worker_launcher_settings) is not true then return false; end if;
  if p_outcome is null or p_outcome not in ('progress','completed','blocked','retry','approval')
    or coalesce(char_length(btrim(p_detail)),0) not between 1 and 500
    or (p_outcome = 'completed' and coalesce(char_length(btrim(p_evidence)),0) not between 1 and 500)
    then raise exception 'Invalid worker report' using errcode = '22023'; end if;
  select * into ticket from private.doug_worker_tickets
    where id = p_id and lane = p_lane and state = 'running' and lease = p_lease and lease_until > now() for update;
  if not found then return false; end if;
  if p_outcome = 'approval' then
    if ticket.approval_id is not null then
      raise exception 'Ticket already received an action-specific decision' using errcode = '22023';
    end if;
    request_id := (public.doug_approval_create('launcher-' || p_lane, p_id::text,
      'release_business_feature', p_detail)->>'id')::uuid;
  end if;
  update private.doug_worker_tickets set
    state = case p_outcome when 'progress' then 'running' when 'approval' then 'awaiting_approval'
      when 'retry' then case when attempts >= 2 then 'failed' else 'queued' end else p_outcome end,
    progress = p_detail, evidence = case when p_outcome = 'completed' then p_evidence end,
    approval_id = coalesce(request_id, approval_id),
    lease = case when p_outcome = 'progress' then p_lease end,
    lease_until = case when p_outcome = 'progress' then now() + interval '15 minutes' end, updated_at = now()
    where id = p_id;
  return true;
end;
$$;

revoke execute on function private.doug_worker_ticket_intake(text,text,text,text) from public, anon, authenticated, service_role;
revoke execute on function public.doug_worker_ticket_submit(text,text,text),
  public.doug_worker_ticket_list(), public.doug_worker_ticket_verified_list(),
  public.doug_worker_ticket_verified_intake(text,text,text,text),
  public.doug_worker_ticket_claim(text), public.doug_worker_ticket_report(text,uuid,uuid,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.doug_worker_ticket_submit(text,text,text),
  public.doug_worker_ticket_list() to authenticated;
grant execute on function public.doug_worker_ticket_verified_list(),
  public.doug_worker_ticket_verified_intake(text,text,text,text),
  public.doug_worker_ticket_claim(text),
  public.doug_worker_ticket_report(text,uuid,uuid,text,text,text) to service_role;

create table private.doug_worker_runs (
  id bigint generated always as identity primary key,
  mode text not null check (mode in ('pilot','scheduled')),
  ran_at timestamptz not null default now(),
  ticket_id uuid references private.doug_worker_tickets(id),
  result text not null,
  nudges_reviewed integer not null default 0,
  dispatch_configured boolean not null default false
);
create table private.doug_instagram_nudge_queue (
  event_key text primary key,
  contact_id text not null check (contact_id in ('391446899','1410084545')),
  kind text not null check (kind in ('score','registered','check-in')),
  due_at timestamptz not null,
  state text not null default 'pending'
    check (state in ('pending','review','manual_review','declined','sending','sent','blocked','uncertain')),
  approval_id uuid references private.doug_approvals(id),
  provider_receipt text,
  updated_at timestamptz not null default now()
);
alter table private.doug_worker_runs enable row level security;
alter table private.doug_instagram_nudge_queue enable row level security;
revoke all on private.doug_worker_runs,private.doug_instagram_nudge_queue from public,anon,authenticated,service_role;

create function private.doug_instagram_pilot()
returns table(contact_id text,lead_id uuid,last_inbound timestamptz,score integer,last_link timestamptz,has_reported_score boolean)
language sql stable set search_path='' as $$
 select t.contact_id,l.id,greatest(t.last_inbound_at,m.inbound),l.current_readiness_score,m.link_sent,
   (coalesce(t.fields->>'score','') ~ '^[0-9]{1,3}%?$'
    or coalesce(t.fields->>'readiness_score','') ~ '^[0-9]{1,3}%?$')
 from public.prephub_dot_ig_agent_thread t
 join private.dot_prephub_links x on x.contact_id=t.contact_id and not x.is_test
 join public.prephub_leads l on l.id=x.lead_id
 join public.lead_operations op on op.lead_id=l.id and op.archived_at is null and op.deleted_at is null
 left join public.prephub_contact_preferences consent on consent.lead_id=l.id
 left join lateral (
   select max(msg.occurred_at) filter(where msg.direction='inbound') as inbound,
          max(msg.occurred_at) filter(where msg.direction='outbound' and msg.body::text ilike '%dpahelpcenter.com%'
            and msg.body::text ~* '(start assessment|readiness assessment)') as link_sent
   from public.ig_dm_conversations c join public.ig_dm_messages msg on msg.conversation_id=c.id
   where c.contact_id=t.contact_id and c.lead_id=l.id and not c.is_test and msg.occurred_at>=now()-interval '7 days'
 ) m on true
 where t.contact_id in ('391446899','1410084545') and not t.handoff
   and coalesce(t.fields->>'dot_status_test_mode','')<>'true'
   and not private.prephub_report_cohort(l.id)
   and not exists(select 1 from public.prephub_autopilot_snapshot snap where snap.id=l.id and snap.stop_reason is not null)
   and not coalesce(consent.email_paused,false)
   and not coalesce(consent.call_paused,false)
   and not exists(select 1 from public.ig_dm_conversations c where c.contact_id=t.contact_id and c.handoff)
$$;

create function private.doug_worker_cron_key_ok(p_key text)
returns boolean language sql stable set search_path='' as $$
  select coalesce(p_key ~ '^[A-Za-z0-9_-]{43}$' and exists(
    select from vault.decrypted_secrets where name='doug_worker_launcher_cron_key' and decrypted_secret=p_key),false)
$$;

create function public.doug_worker_scheduled_tick(p_key text,p_mode text,p_dispatch boolean)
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
 if not private.doug_worker_cron_key_ok(p_key) or p_mode is null or p_mode not in ('pilot','scheduled') then return null; end if;
 if not pg_try_advisory_xact_lock(hashtext('doug-worker-scheduled-tick')) then return jsonb_build_object('status','busy'); end if;

 if p_mode='pilot' then
   select * into ticket from private.doug_worker_tickets where source_event='supabase-launcher-pilot-329' and state='queued'
     for update skip locked;
   if ticket.id is null then return jsonb_build_object('status','pilot_already_ran'); end if;
 elsif (select enabled from private.doug_worker_launcher_settings where singleton) is not true then
   return jsonb_build_object('status','off');
 else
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

create function public.doug_instagram_nudge_finish(p_key text,p_event text,p_state text,p_provider text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not private.doug_worker_cron_key_ok(p_key) or coalesce(p_state,'') not in ('sent','blocked','uncertain') then return false; end if;
 update private.doug_instagram_nudge_queue set state=p_state,provider_receipt=left(p_provider,120),updated_at=now()
 where event_key=p_event and state='sending';
 return found;
end;
$$;

create function private.doug_worker_cron_enqueue(p_mode text)
returns bigint language plpgsql security definer set search_path='' as $$
declare cron_key text; gateway_jwt text;
begin
 if p_mode not in ('pilot','scheduled') then return null; end if;
 select decrypted_secret into cron_key from vault.decrypted_secrets where name='doug_worker_launcher_cron_key';
 select decrypted_secret into gateway_jwt from vault.decrypted_secrets where name='doug_worker_launcher_anon_jwt';
 if cron_key is null or gateway_jwt is null then return null; end if;
 return net.http_post(url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/worker-launcher',
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||gateway_jwt,'x-worker-launcher-key',cron_key),
   body:=jsonb_build_object('mode',p_mode),timeout_milliseconds:=20000);
end;
$$;
revoke execute on function private.doug_instagram_pilot(),private.doug_worker_cron_key_ok(text),
  private.doug_worker_cron_enqueue(text),public.doug_worker_scheduled_tick(text,text,boolean),
  public.doug_instagram_nudge_finish(text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.doug_worker_scheduled_tick(text,text,boolean),public.doug_instagram_nudge_finish(text,text,text,text) to service_role;

select private.doug_worker_ticket_intake('lifestyle','supabase-launcher-pilot-329','gate','Verify the live pilot queue without contacting anyone.');
select cron.schedule('doug-worker-launcher-30m','0,30 * * * *',
  $job$select private.doug_worker_cron_enqueue('scheduled')$job$);
select cron.alter_job(jobid,active:=false) from cron.job where jobname='doug-worker-launcher-30m';
