-- Keep the currently deployed one-at-a-time queue and its existing signed links.
alter table private.doug_approvals drop constraint doug_approvals_decision_source_check,
  add constraint doug_approvals_decision_source_check
    check (decision_source in ('sms','dashboard','lifestyle','owner_chat','tap'));
alter table private.doug_approval_notices drop constraint doug_approval_notices_kind_check,
  add constraint doug_approval_notices_kind_check check (kind in ('initial','reminder','completion'));

create or replace function private.doug_approval_decide(p_id uuid,p_decision text,p_source text,p_actor uuid) returns jsonb
language plpgsql set search_path='' as $$
declare request private.doug_approvals;
begin
  if p_decision not in ('YES','NO') or p_decision is null then raise exception 'Invalid decision'; end if;
  update private.doug_approvals set decision=p_decision,decision_source=p_source,decided_by=p_actor,decided_at=now()
    where id=p_id and decision is null and expires_at>now() returning * into request;
  if request.id is null then
    select * into request from private.doug_approvals where id=p_id;
    if request.id is null then return null; end if;
    return private.doug_approval_public(request);
  end if;
  if p_decision='YES' and request.worker not in ('approval-link-test','owner-sms-verification') then
    insert into private.doug_approval_continuations(approval_id) values (p_id) on conflict do nothing;
  end if;
  return private.doug_approval_public(request);
end;
$$;

create or replace function private.doug_approval_tap_payload(p_id uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('code',a.code,'summary',a.summary,'action',a.action,
    'decision',coalesce(a.decision,'PENDING'),'expires_at',a.expires_at,
    'test',a.worker in ('approval-link-test','owner-sms-verification'),
    'google_reconnect',a.worker='lifestyle-contacts' and a.task_key='google-contact-reconnect-v2')
  from private.doug_approvals a where a.id=p_id and a.expires_at>now();
$$;

create or replace function public.doug_approval_tap_decide(p_token text,p_decision text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  if p_decision is null or p_decision not in ('YES','NO') then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
  target:=private.doug_approval_tap_target(p_token);
  if target is null then return null; end if;
  perform 1 from private.doug_approvals where id=target and decision is null and expires_at>now() for update;
  if not found then return null; end if;
  perform private.doug_approval_decide(target,p_decision,'tap',null);
  return private.doug_approval_tap_payload(target);
end;
$$;

-- A completed continuation can produce one final text. Failures and blockers stay in the feed.
create function private.doug_approval_job_notice() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.completed_at is not null and old.completed_at is null and exists (
    select 1 from private.doug_approvals where id=new.approval_id
      and worker not in ('approval-link-test','owner-sms-verification')
  ) then
    insert into private.doug_approval_notices(approval_id,kind,due_at)
      values(new.approval_id,'completion',now()) on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function private.doug_approval_job_notice() from public,anon,authenticated,service_role;
create trigger doug_approval_job_notice after update of completed_at on private.doug_approval_continuations
for each row execute function private.doug_approval_job_notice();

create or replace function public.doug_approval_notice_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  item private.doug_approval_notices;
  request private.doug_approvals;
  tap_token text;
begin
  perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
  if not private.doug_approval_sms_slot_occupied() then
    select n.* into item from private.doug_approval_notices n
    join private.doug_approvals a on a.id=n.approval_id
    where n.kind='initial' and n.due_at<=now() and n.resolved_at is null
      and (n.lease_until is null or n.lease_until<=now())
      and a.decision is null and a.expires_at>now()
    order by n.due_at,a.created_at,a.id limit 1 for update of n skip locked;
  end if;
  if item.approval_id is null then
    select * into item from private.doug_approval_notices
    where kind='completion' and due_at<=now() and resolved_at is null
      and (lease_until is null or lease_until<=now()) order by due_at,approval_id limit 1 for update skip locked;
  end if;
  if item.approval_id is null then return null; end if;
  if item.kind='initial' then
    tap_token:=private.doug_approval_tap_token(item.approval_id);
    if tap_token is null then return null; end if;
  end if;
  update private.doug_approval_notices set lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    where approval_id=item.approval_id and kind=item.kind returning * into item;
  select * into strict request from private.doug_approvals where id=item.approval_id;
  return private.doug_approval_public(request)||jsonb_build_object('lease_id',item.lease_id,'kind',item.kind,
    'event_key','doug-approval:'||item.approval_id||':'||item.kind,'tap_token',tap_token,
    'job_outcome',(select outcome from private.doug_approval_continuations where approval_id=item.approval_id));
end;
$$;

create function public.doug_approval_alert_allowed(p_event text,p_token text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from private.doug_approval_notices n
    join private.doug_approvals a on a.id=n.approval_id
    left join private.doug_approval_continuations c on c.approval_id=a.id
    where p_event='doug-approval:'||n.approval_id||':'||n.kind
      and n.lease_until>now() and n.resolved_at is null and
      ((n.kind='completion' and c.outcome='completed' and c.completed_at is not null and p_token is null) or
       (n.kind='initial' and a.decision is null and a.expires_at>now()
        and n.approval_id=private.doug_approval_tap_target(p_token)))
  );
$$;
revoke execute on function public.doug_approval_alert_allowed(text,text) from public,anon,authenticated;
grant execute on function public.doug_approval_alert_allowed(text,text) to service_role;

select cron.alter_job(jobid,command:=$worker$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='doug_approval_worker_url' limit 1),
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',s.decrypted_secret),
    body:='{"action":"dispatch_notices"}'::jsonb,timeout_milliseconds:=30000
  )
  from vault.decrypted_secrets s where s.name='doug_approval_notice_worker_secret'
    and exists(select 1 from vault.decrypted_secrets where name='doug_approval_worker_url')
    and exists(
      select 1 from private.doug_approval_notices n join private.doug_approvals a on a.id=n.approval_id
      where n.due_at<=now() and n.resolved_at is null and (n.lease_until is null or n.lease_until<=now())
        and (n.kind='completion' or (n.kind='initial' and a.decision is null and a.expires_at>now()
          and not private.doug_approval_sms_slot_occupied()))
    );
$worker$)
from cron.job where jobname='doug-approval-notice-worker';
