create table private.dot_nancy_reviews (
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  step text not null,
  due_at timestamptz not null,
  action text not null check (action in ('retry','flag')),
  action_at timestamptz not null default now(),
  detail text not null,
  push_key text,
  primary key(lead_id,step,due_at,action)
);

create function private.dot_supervise_nancy()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  item record;
  attempts integer := 0;
  key text;
begin
  if not pg_try_advisory_xact_lock(59212040) then return 0; end if;
  for item in
    select s.*, d.hold_reason,d.subject,d.message,prior.status as prior_status, prior.detail as prior_detail,
      prior.provider_id, retry.action_at as retry_at, retry.push_key as retry_key, delivery.status as retry_status
    from private.nancy_stuck_steps s
    join private.nancy_due_steps d using(lead_id,step,due_at)
    left join public.prephub_audit_outbox prior on prior.event_key=s.push_key and prior.channel='email'
    left join private.dot_nancy_reviews retry on (retry.lead_id,retry.step,retry.due_at)=(s.lead_id,s.step,s.due_at) and retry.action='retry'
    left join public.prephub_audit_outbox delivery on delivery.event_key=retry.push_key and delivery.channel='email'
    where s.status='stuck' and s.stuck_since<now()-interval '24 hours'
      and not exists (select 1 from private.dot_nancy_reviews flag where flag.action='flag'
        and (flag.lead_id,flag.step,flag.due_at)=(s.lead_id,s.step,s.due_at))
      and (retry.action_at is null or retry.action_at<now()-interval '24 hours')
    order by s.stuck_since limit 50
  loop
    key := 'dot-nancy:'||item.lead_id||':'||item.step||':'||(extract(epoch from item.due_at)::bigint)::text;
    -- A missing touch or a documented provider rejection can be retried. An
    -- ambiguous receipt, an accepted send, or a pending send must not be replayed.
    if item.retry_at is null and item.subject is not null and item.hold_reason is null
      and (item.push_key is null or (item.prior_status='needs_review' and item.provider_id is null
        and item.prior_detail ~ '^Resend rejected the email \((408|429)\)$'))
      and not private.nancy_has_existing_touch(item.lead_id,item.step,item.due_at,item.push_key)
      and exists(select 1 from public.prephub_autopilot_settings a where a.id and a.enabled
        and a.production_released and not a.paused and (a.pilot_lead_id is null or a.pilot_lead_id=item.lead_id))
    then
      insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content,available_at)
      values(key,item.lead_id,'email','next_step',item.subject,item.message,now())
      on conflict(event_key,channel) do nothing;
      insert into private.dot_nancy_reviews(lead_id,step,due_at,action,detail,push_key)
      values(item.lead_id,item.step,item.due_at,'retry','One guarded email retry queued',key)
      on conflict do nothing;
      update private.nancy_stuck_steps s set push_key=coalesce(s.push_key,key),pushed_at=coalesce(s.pushed_at,now())
      where (s.lead_id,s.step,s.due_at)=(item.lead_id,item.step,item.due_at);
      attempts := attempts+1;
    elsif item.retry_at is not null or coalesce(item.prior_status,'') not in ('pending','sending') then
      insert into private.dot_nancy_reviews(lead_id,step,due_at,action,detail)
      values(item.lead_id,item.step,item.due_at,'flag',case when item.retry_at is not null
        then 'Still stuck after one retry · '||coalesce(item.retry_status,'delivery unavailable')
        else 'No safe retry · '||coalesce(item.hold_reason,item.prior_status,item.reason) end)
      on conflict do nothing;
      insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
      values ('dot-nancy:flagged:'||(now() at time zone 'America/New_York')::date,'blocked','Dot / Nancy',
        'Dot flagged one or more leads that have been stuck for over 24 hours.',
        'See the affected leads in the end-of-day report or in Manager → Nancy · Stuck leads.','logged')
      on conflict(event_key) do nothing;
    end if;
  end loop;
  return attempts;
end;
$$;
revoke all on function private.dot_supervise_nancy() from public, anon, authenticated;
select cron.schedule('dot-nancy-supervision','7,37 * * * *','select private.dot_supervise_nancy()');

-- Daily transcript review remains inactive until the owner enables it.
create table private.dot_daisy_audit_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into private.dot_daisy_audit_settings(singleton) values(true);
create table private.dot_daisy_audits (
  report_day date primary key,
  state text not null check (state in ('running','complete','failed','empty')),
  call_count integer,
  result jsonb,
  started_at timestamptz not null default now()
);

create function public.dot_daisy_claim_audit(p_day date,p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare recent jsonb;
begin
  if not exists(select 1 from private.dot_daisy_audit_settings where singleton and enabled)
    or not exists(select 1 from vault.decrypted_secrets where name='prephub_autopilot_worker' and decrypted_secret=p_key)
    or p_day is distinct from (now() at time zone 'America/New_York')::date-1 then return null; end if;
  insert into private.dot_daisy_audits(report_day,state) values(p_day,'running') on conflict do nothing;
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',a.id,'transcript',a.result->'transcript','outcome',a.result->>'outcome',
    'script', case when s.version::text=a.payload->>'script_version' then s.content end
  ) order by a.executed_at),'[]') into recent
  from public.daisy_crm_actions a
  left join public.daisy_call_scripts s on s.id::text=a.payload->>'script_id'
  where a.kind='call' and a.provider_id is not null
    and a.executed_at>=p_day::timestamp at time zone 'America/New_York'
    and a.executed_at<(p_day+1)::timestamp at time zone 'America/New_York'
    and not private.prephub_report_cohort(a.lead_id)
    and jsonb_typeof(a.result->'transcript')='array' and a.result->'transcript'<>'[]';
  return recent;
end;
$$;

create function public.dot_daisy_finish_audit(p_day date,p_state text,p_call_count integer,p_result jsonb)
returns void language sql security definer set search_path = '' as $$
  update private.dot_daisy_audits set state=p_state,call_count=p_call_count,result=p_result
  where report_day=p_day and state='running' and p_state in ('complete','failed','empty')
$$;
revoke all on function public.dot_daisy_claim_audit(date,text),public.dot_daisy_finish_audit(date,text,integer,jsonb)
  from public,anon,authenticated;
grant execute on function public.dot_daisy_claim_audit(date,text),public.dot_daisy_finish_audit(date,text,integer,jsonb)
  to service_role;

select cron.schedule('dot-daisy-audit','20 4,5,6 * * *',$job$
  select net.http_post(
    url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/dot-daisy-daily-audit',
    headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',v.decrypted_secret),
    body := jsonb_build_object('day',(now() at time zone 'America/New_York')::date-1),
    timeout_milliseconds := 55000
  )
  from vault.decrypted_secrets v
  where v.name='prephub_autopilot_worker'
    and (now() at time zone 'America/New_York')::time >= time '00:20'
    and (now() at time zone 'America/New_York')::time < time '01:00'
    and exists(select 1 from private.dot_daisy_audit_settings where singleton and enabled)
$job$);
