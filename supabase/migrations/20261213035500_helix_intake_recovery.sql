create table private.doug_helix_dispatch_watch (
  singleton boolean primary key default true check(singleton),
  activated_at timestamptz not null default clock_timestamp(),
  last_seen timestamptz not null default clock_timestamp()
);
insert into private.doug_helix_dispatch_watch default values;
create table private.doug_helix_gatekeeper_receipts (
  intake_key text primary key,
  outage timestamptz not null,
  picked_up_at timestamptz not null default clock_timestamp()
);
create table private.doug_helix_outage_notices (
  outage timestamptz primary key,
  status text not null default 'pending' check(status in ('pending','sending','accepted','failed','uncertain','suppressed'))
);
alter table private.doug_helix_dispatch_watch enable row level security;
alter table private.doug_helix_gatekeeper_receipts enable row level security;
alter table private.doug_helix_outage_notices enable row level security;
revoke all on private.doug_helix_dispatch_watch,private.doug_helix_gatekeeper_receipts,private.doug_helix_outage_notices
  from public,anon,authenticated,service_role;

alter function public.doug_specialist_runner(text,text,jsonb) rename to doug_specialist_runner_before_monitor;
revoke all on function public.doug_specialist_runner_before_monitor(text,text,jsonb) from public,anon,authenticated,service_role;
create function public.doug_specialist_runner(p_key text,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  result := public.doug_specialist_runner_before_monitor(p_key,p_action,p_data);
  if p_action='dispatch' and result->>'status' in ('ready','idle') then
    update private.doug_helix_dispatch_watch set last_seen=clock_timestamp()
    where singleton and last_seen<clock_timestamp()-interval '20 seconds';
  end if;
  return result;
end;
$$;
revoke all on function public.doug_specialist_runner(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.doug_specialist_runner(text,text,jsonb) to service_role;

alter table private.doug_helix_voice_intake add column recovery_attempts smallint not null default 0,
  add column recovery_started_at timestamptz;
create function public.doug_helix_claim_voice_retry()
returns text language sql security definer set search_path='' as $$
  with retry as (
    select provider_sid from private.doug_helix_voice_intake
    where (status='failed' or (status='transcribing' and coalesce(recovery_started_at,received_at)<now()-interval '2 minutes'))
      and ticket_id is null and recovery_attempts<2 and received_at>now()-interval '90 minutes'
      and coalesce(recovery_started_at,received_at)<now()-interval '2 minutes'
    order by received_at,provider_sid limit 1 for update skip locked
  )
  update private.doug_helix_voice_intake intake set status='transcribing',ack_status=null,
    recovery_started_at=now(),recovery_attempts=intake.recovery_attempts+1
  from retry where intake.provider_sid=retry.provider_sid returning intake.provider_sid;
$$;

create function public.doug_helix_claim_outage_notice()
returns text language sql security definer set search_path='' as $$
  update private.doug_helix_outage_notices n set status='sending'
  from private.doug_helix_dispatch_watch w
  where w.singleton and w.last_seen<now()-interval '90 seconds' and n.outage=w.last_seen and n.status='pending'
  returning n.outage::text;
$$;
create function public.doug_helix_finish_outage_notice(p_outage timestamptz,p_status text)
returns void language sql security definer set search_path='' as $$
  update private.doug_helix_outage_notices set status=p_status
  where outage=p_outage and status='sending' and p_status in ('accepted','failed','uncertain','suppressed');
$$;
revoke all on function public.doug_helix_claim_voice_retry(),public.doug_helix_claim_outage_notice(),public.doug_helix_finish_outage_notice(timestamptz,text)
  from public,anon,authenticated;
grant execute on function public.doug_helix_claim_voice_retry(),public.doug_helix_claim_outage_notice(),public.doug_helix_finish_outage_notice(timestamptz,text)
  to service_role;

create function private.doug_helix_pick_up_pending(p_activated_at timestamptz,p_last_seen timestamptz)
returns integer language plpgsql security definer set search_path='' as $$
declare picked_up integer;
begin
  with intake as (
    select t.id::text as intake_key
    from private.doug_worker_tickets t
    where t.state in ('queued','blocked') and (t.source in ('sms','voice') or (t.source='lifestyle' and t.source_event like 'helix:%'))
      and t.created_at>=greatest(p_activated_at,p_last_seen-interval '2 minutes')
    union all
    select 'memo:'||v.provider_sid from private.doug_helix_voice_intake v
    where v.ticket_id is null and v.received_at>=greatest(p_activated_at,p_last_seen-interval '2 minutes')
  ), receipts as (
    insert into private.doug_helix_gatekeeper_receipts(intake_key,outage)
    select intake_key,p_last_seen from intake
    on conflict do nothing returning intake_key
  )
  insert into private.doug_worker_tickets(source,source_event,lane,request,assigned_agent,route_category,route_reason,state,progress)
  select 'lifestyle','helix-fallback:'||intake_key,'iris','Gatekeeper received a Helix intake item during a dispatch outage.',
    'approvals','approvals','Helix dispatch heartbeat expired.','completed','Gatekeeper recorded the receipt. The original request stays queued for follow-up.'
  from receipts on conflict(source,source_event) do nothing;
  get diagnostics picked_up=row_count;
  return picked_up;
end;
$$;
revoke all on function private.doug_helix_pick_up_pending(timestamptz,timestamptz) from public,anon,authenticated,service_role;

create function private.doug_helix_failover_tick()
returns void language plpgsql security definer set search_path='' as $$
declare watched private.doug_helix_dispatch_watch;
  picked_up integer;
  sms_headers jsonb;
begin
  select jsonb_build_object('x-prephub-sms-key',decrypted_secret,'Content-Type','application/json') into sms_headers
  from vault.decrypted_secrets where name='prephub_autopilot_worker';
  if sms_headers is null then return; end if;
  if exists(select 1 from private.doug_helix_voice_intake
    where (status='failed' or (status='transcribing' and coalesce(recovery_started_at,received_at)<now()-interval '2 minutes'))
      and ticket_id is null and recovery_attempts<2 and received_at>now()-interval '90 minutes'
      and coalesce(recovery_started_at,received_at)<now()-interval '2 minutes') then
    perform net.http_post(url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-sms?action=helix-voice-recover',
      headers:=sms_headers,body:='{}'::jsonb,timeout_milliseconds:=15000);
  end if;
  select * into watched from private.doug_helix_dispatch_watch where singleton;
  if not found or watched.last_seen>=now()-interval '90 seconds' then return; end if;
  picked_up := private.doug_helix_pick_up_pending(watched.activated_at,watched.last_seen);
  if picked_up>0 then
    insert into private.doug_helix_outage_notices(outage) values(watched.last_seen) on conflict do nothing;
    perform private.lifestyle_agents_publish();
  end if;
  if exists(select 1 from private.doug_helix_outage_notices where outage=watched.last_seen and status='pending') then
    perform net.http_post(url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-sms?action=helix-outage-notice',
      headers:=sms_headers,body:='{}'::jsonb,timeout_milliseconds:=15000);
  end if;
end;
$$;
revoke all on function private.doug_helix_failover_tick() from public,anon,authenticated,service_role;
select cron.schedule('helix-gatekeeper-intake-failover','* * * * *',$cron$select private.doug_helix_failover_tick();$cron$);

create function private.doug_helix_resolve_legacy_dispatcher()
returns trigger language plpgsql set search_path='' as $$
begin
  new.assigned_agent := 'helix';
  new.route_reason := 'Owner addressed Helix directly.';
  return new;
end;
$$;
create trigger doug_helix_resolve_legacy_dispatcher before insert on private.doug_worker_tickets
for each row when (new.assigned_agent='dispatcher'
  and new.request ~* '^[[:space:]]*helix[[:space:],:]'
  and (new.source in ('sms','voice') or (new.source='lifestyle' and new.source_event like 'helix:%')))
execute function private.doug_helix_resolve_legacy_dispatcher();

update private.doug_worker_tickets set assigned_agent='helix',
  route_reason='Recovered the explicit owner Helix SMS from the legacy Dispatcher label.',
  progress='The Manager login bootstrap was restored in PR #412. The owner dashboard opened and the code email was delivered.',
  state='completed',updated_at=now()
where id='f1c9f8ed-56b0-4d1d-9c5a-37efdb131b6e' and source='sms' and state='queued' and assigned_agent='dispatcher';
notify pgrst,'reload schema';
