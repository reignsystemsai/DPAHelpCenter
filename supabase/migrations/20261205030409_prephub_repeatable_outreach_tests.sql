-- Remove the app-specific SMS daily limit while keeping consent and the inbox guards.
CREATE OR REPLACE FUNCTION public.prephub_audit_sms_spacing(p_lead uuid, p_phone text, p_job uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(select from public.prephub_autopilot_snapshot l
    where l.id=p_lead and l.stop_reason is null and not coalesce(l.call_paused,false)
      and private.prephub_sms_can_send(l.id,p_phone)
      and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
      and not exists(select from public.lead_communications c where c.lead_id=l.id and c.channel='email'
        and c.direction='inbound' and c.occurred_at>now()-interval '30 days'));
$function$;

-- Only an explicit request creates a new after-hours test message.
create function public.prephub_request_test_sms(p_lead uuid, p_request uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare job_id uuid; destination text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role'
     and session_user not in ('postgres','supabase_admin')
     and not exists(select from public.manager_members where user_id=(select auth.uid()) and active and role='owner') then
    raise exception 'PREPHUB owner permission required';
  end if;
  if p_request is null then raise exception 'A test request ID is required'; end if;
  select private.prephub_e164(l.phone) into destination from public.prephub_autopilot_snapshot l
    where l.id=p_lead and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone));
  if destination is null then return null; end if;
  insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,status,due_at,expires_at,is_test,context)
  values(p_lead,destination,'requested-routing-test:'||p_lead||':'||p_request,'manual','queued',now(),now()+interval '15 minutes',false,
    jsonb_build_object('requested_routing_test',true,'owner_test',true,
      'body','DPA Help Center: Requested PREPHUB test message. Reply STOP to opt out.'))
  on conflict(event_key) do nothing returning id into job_id;
  if job_id is null then
    select q.id into job_id from private.prephub_sms_queue q
      where q.event_key='requested-routing-test:'||p_lead||':'||p_request;
  end if;
  return job_id;
end;
$$;
revoke all on function public.prephub_request_test_sms(uuid,uuid) from public,anon;
grant execute on function public.prephub_request_test_sms(uuid,uuid) to authenticated,service_role;

create function public.prephub_requested_test_sms_eligible(p_job uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select from private.prephub_sms_queue q
    where q.id=p_job and q.kind='manual' and q.context->'requested_routing_test'='true'::jsonb
      and q.event_key like ('requested-routing-test:'||q.lead_id||':%')
      and q.context->>'body'='DPA Help Center: Requested PREPHUB test message. Reply STOP to opt out.'
      and public.prephub_sms_eligible(q.id));
$$;
revoke all on function public.prephub_requested_test_sms_eligible(uuid) from public,anon,authenticated;
grant execute on function public.prephub_requested_test_sms_eligible(uuid) to service_role;

-- Allow the owner to control outbound release independently of the scorecard.
drop trigger if exists daisy_lab_guard_release on public.prephub_autopilot_settings;

-- Keep the scorecard and fix the variable/column name collision in its queue.
CREATE OR REPLACE FUNCTION public.daisy_lab_queue(p_scope text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare run uuid; generation text; requested_fingerprint text;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' and session_user not in ('postgres','supabase_admin')
    and not exists(select from public.manager_members where user_id=(select auth.uid()) and active and role='owner')
    then raise exception 'Daisy Lab owner permission required'; end if;
  if not pg_try_advisory_xact_lock(59209406) then return null; end if;
  select provider_revision into generation from private.daisy_lab_release_state where id;
  requested_fingerprint:=private.daisy_lab_fingerprint();
  select id into run from public.daisy_lab_runs r where r.scope=p_scope and r.fingerprint=requested_fingerprint
    and status in ('queued','running') order by requested_at desc limit 1;
  if found then return run; end if;
  insert into public.daisy_lab_runs(scope,fingerprint,provider_revision) values(p_scope,requested_fingerprint,generation) returning id into run;
  insert into public.daisy_lab_results(run_id,scenario_key,scenario)
    select run,key,to_jsonb(s) from public.daisy_lab_scenarios s
    where enabled and (p_scope='full' or p_scope='category:'||category or p_scope='scenario:'||key);
  if not found then raise exception 'No scenarios selected'; end if;
  return run;
end;
$function$;
