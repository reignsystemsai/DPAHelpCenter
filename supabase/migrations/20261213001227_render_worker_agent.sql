alter table private.doug_worker_tickets add column agent_operation text
  check (agent_operation is null or agent_operation in ('intake_audit','pilot_audit','launcher_audit','refresh_pilot_summary'));

create function private.doug_render_agent_key_ok(p_key text)
returns boolean language sql stable set search_path='' as $$
  select coalesce(p_key ~ '^[A-Za-z0-9_-]{43}$' and exists(
    select 1 from vault.decrypted_secrets where name='doug_worker_render_key' and decrypted_secret=p_key),false)
$$;

create function public.doug_render_agent_claim(p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t private.doug_worker_tickets; r bigint;
begin
 if not private.doug_render_agent_key_ok(p_key) then return null; end if;
 if not pg_try_advisory_xact_lock(hashtext('doug-worker-scheduled-tick')) then return jsonb_build_object('status','busy'); end if;
 if not exists(select 1 from private.doug_worker_launcher_settings where singleton and enabled) then
   return jsonb_build_object('status','off');
 end if;
 update private.doug_worker_runs set result='blocked' where mode='launcher' and result='running'
   and ticket_id in (select id from private.doug_worker_tickets where state='running' and lease_until<=now());
 update private.doug_worker_tickets
   set state='blocked',progress='The runtime stopped before verifying completion.',lease=null,lease_until=null,updated_at=now()
   where state='running' and lease_until<=now();
 update private.doug_worker_tickets x
   set state=case when a.decision='NO' then 'declined' else 'blocked' end,
       progress=case when a.decision='NO' then 'Owner declined in #319.' else 'The decision expired.' end,updated_at=now()
 from private.doug_approvals a
 where x.state='awaiting_approval' and x.approval_id=a.id
   and (a.decision='NO' or a.decision is null and a.expires_at<=now());
 select x.* into t
 from private.doug_worker_tickets x
 where x.state='queued' or (x.state='awaiting_approval' and exists(
   select 1 from private.doug_approvals a join private.doug_approval_continuations c on c.approval_id=a.id
   where a.id=x.approval_id and a.decision='YES' and c.completed_at is null
     and a.worker='launcher-'||x.lane and a.task_key=x.id::text))
 order by x.created_at,x.id limit 1 for update skip locked;
 if not found then
   insert into private.doug_worker_runs(mode,result) values('launcher','idle') returning id into r;
   return jsonb_build_object('status','idle','run_id',r);
 end if;
 update private.doug_worker_tickets set state='running',attempts=attempts+1,
   lease=gen_random_uuid(),lease_until=now()+interval '10 minutes',updated_at=now() where id=t.id returning * into t;
 insert into private.doug_worker_runs(mode,ticket_id,result) values('launcher',t.id,'running') returning id into r;
 return jsonb_build_object('status','claimed','run_id',r,'id',t.id,'lease',t.lease,
   'request',t.request,'resumed',t.approval_id is not null,
   'operation',case when t.approval_id is not null then coalesce(t.agent_operation,'refresh_pilot_summary') end);
end;
$$;

create function public.doug_render_agent_work(p_key text,p_id uuid,p_lease uuid,p_run bigint,p_operation text,p_detail text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t private.doug_worker_tickets; result text; detail text; proof jsonb; approval uuid; title text;
begin
 if not private.doug_render_agent_key_ok(p_key) then return null; end if;
 if not exists(select 1 from private.doug_worker_launcher_settings where singleton and enabled) then return null; end if;
 select * into t from private.doug_worker_tickets where id=p_id and state='running' and lease=p_lease and lease_until>now()
   for update;
 if not found or not exists(select 1 from private.doug_worker_runs r where r.id=p_run and r.ticket_id=t.id and r.result='running') then return null; end if;
 title:=replace(left(coalesce(p_detail,''),240),chr(10),' ');
 result:='completed';
 begin
   if t.approval_id is not null and p_operation is distinct from coalesce(t.agent_operation,'refresh_pilot_summary')
       and p_operation is distinct from 'blocked' then
     result:='blocked'; detail:='The requested action differs from the approved action.';
   elsif p_operation='intake_audit' then
     proof:=public.prephub_intake_business_counts()||jsonb_build_object('unresolved_capture_failures',
       (select count(*) from private.prephub_intake_receipts where saved_at is null and failure_code is not null
         and received_at>=now()-interval '48 hours'));
     detail:='Verified live PREPHUB intake totals and recent capture failures.';
   elsif p_operation='pilot_audit' then
     proof:=jsonb_build_object('verified_eligible',(select count(*) from private.doug_instagram_pilot()),
       'review',(select count(*) from private.doug_instagram_nudge_queue where state in ('review','manual_review')),
       'sent',(select count(*) from private.doug_instagram_nudge_queue where state='sent'));
     detail:='Verified the Instagram pilot follow-up queue and eligibility.';
   elsif p_operation='launcher_audit' then
     proof:=jsonb_build_object('enabled',(select enabled from private.doug_worker_launcher_settings where singleton),
       'queued',(select count(*) from private.doug_worker_tickets where state='queued'),
       'awaiting_decision',(select count(*) from private.doug_worker_tickets where state='awaiting_approval'));
     detail:='Verified launcher configuration and queue states.';
   elsif p_operation='refresh_pilot_summary' then
     if t.approval_id is null then
       approval:=(public.doug_approval_create('launcher-'||t.lane,t.id::text,'release_business_feature',
         'Refresh private PREPHUB summaries for the two Instagram pilot contacts?','critical')->>'id')::uuid;
       result:='awaiting_approval'; detail:='Waiting for the owner’s YES or NO in #319.';
     elsif exists(select 1 from private.doug_approvals a join private.doug_approval_continuations c on c.approval_id=a.id
         where a.id=t.approval_id and a.decision='YES' and c.completed_at is null
           and a.worker='launcher-'||t.lane and a.task_key=t.id::text) then
       perform private.prephub_refresh_instagram_pilot_summaries();
       proof:=jsonb_build_object('pilot_summary_refresh','completed','contacts_messaged',0);
       detail:='Refreshed and verified PREPHUB pilot summaries after YES.';
     else
       result:='blocked'; detail:='No active YES decision exists for this exact operation.';
     end if;
   else
     result:='blocked'; detail:=coalesce(nullif(title,''),'The ticket requires an operation unavailable to this launcher.');
   end if;
 exception when others then
   result:='blocked'; detail:='The approved tool failed verification ('||sqlstate||').';
 end;
 if t.approval_id is not null and result in ('completed','blocked') then
   update private.doug_approval_continuations
     set claimed_at=coalesce(claimed_at,now()),completed_at=now(),outcome=result
     where approval_id=t.approval_id and completed_at is null;
 end if;
 update private.doug_worker_tickets set state=result,progress=detail,evidence=left(proof::text,500),
   approval_id=coalesce(approval,t.approval_id),
   agent_operation=case when p_operation in ('intake_audit','pilot_audit','launcher_audit','refresh_pilot_summary')
     then p_operation else t.agent_operation end,
   lease=null,lease_until=null,updated_at=now() where id=t.id;
 update private.doug_worker_runs x set result=case when proof is not null then 'completed'
      when approval is not null then 'awaiting_approval' else 'blocked' end
   where x.id=p_run;
 return jsonb_build_object('status',result,'run_id',p_run,'ticket_id',p_id);
end;
$$;

revoke execute on function private.doug_render_agent_key_ok(text),public.doug_render_agent_claim(text),
 public.doug_render_agent_work(text,uuid,uuid,bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function public.doug_render_agent_claim(text),public.doug_render_agent_work(text,uuid,uuid,bigint,text,text) to service_role;
