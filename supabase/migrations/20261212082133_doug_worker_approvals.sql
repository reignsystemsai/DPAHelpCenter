-- #319. These are business approvals. Platform approval requests are never enrolled here.
create table private.doug_approvals (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^A[0-9A-F]{8}$'),
  worker text not null check (worker ~ '^[a-z][a-z0-9_-]{1,31}$'),
  task_key text not null check (task_key ~ '^[a-zA-Z0-9:_-]{1,100}$'),
  action text not null check (action in (
    'instagram_dm_cutover','partner_referral_release','release_business_feature','publish_business_content','approve_invoice_draft'
  )),
  urgency text not null default 'routine' check (urgency in ('routine','critical')),
  summary text not null check (length(summary) between 1 and 115 and summary !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decision text check (decision in ('YES','NO')),
  decision_source text check (decision_source in ('sms','dashboard','lifestyle')),
  decided_at timestamptz,
  decided_by uuid references auth.users(id),
  unique (worker,task_key),
  check (expires_at>created_at),
  check ((decision is null)=(decided_at is null) and (decision is null)=(decision_source is null))
);
create table private.doug_approval_notices (
  approval_id uuid not null references private.doug_approvals(id),
  kind text not null check (kind in ('initial','reminder')),
  due_at timestamptz not null,
  lease_id uuid,
  lease_until timestamptz,
  resolved_at timestamptz,
  outcome text check (outcome in ('sent','failed','uncertain','suppressed')),
  primary key(approval_id,kind)
);
create index doug_approval_pending_notice_due on private.doug_approval_notices(due_at)
  where resolved_at is null;
create table private.doug_approval_sms_replies (
  message_sid text primary key check (message_sid ~* '^SM[0-9a-f]{32}$'),
  approval_id uuid not null references private.doug_approvals(id),
  recorded_at timestamptz not null default now()
);
create table private.doug_approval_continuations (
  approval_id uuid primary key references private.doug_approvals(id),
  queued_at timestamptz not null default now(),
  claimed_at timestamptz,
  lease_id uuid,
  lease_until timestamptz,
  completed_at timestamptz,
  outcome text check (outcome in ('completed','blocked','failed'))
);
alter table private.doug_approvals enable row level security;
alter table private.doug_approval_notices enable row level security;
alter table private.doug_approval_sms_replies enable row level security;
alter table private.doug_approval_continuations enable row level security;
revoke all on private.doug_approvals,private.doug_approval_notices,private.doug_approval_sms_replies,
  private.doug_approval_continuations from public,anon,authenticated,service_role;

create function private.doug_approval_public(p_row private.doug_approvals) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',p_row.id,'code',p_row.code,'worker',p_row.worker,'task_key',p_row.task_key,
    'action',p_row.action,'summary',p_row.summary,'urgency',p_row.urgency,
    'reminder_due',p_row.decision is null and p_row.expires_at>now() and p_row.created_at<=now()-interval '1 hour','created_at',p_row.created_at,'expires_at',p_row.expires_at,
    'decided_at',p_row.decided_at,'decision_source',p_row.decision_source,
    'decision',coalesce(p_row.decision,case when p_row.expires_at<=now() then 'EXPIRED' else 'PENDING' end));
$$;

create function public.doug_approval_create(p_worker text,p_task_key text,p_action text,p_summary text,p_urgency text default 'routine') returns jsonb
language plpgsql security definer set search_path='' as $$
declare request private.doug_approvals;
begin
  insert into private.doug_approvals(code,worker,task_key,action,summary,urgency,expires_at)
  values ('A'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)),p_worker,p_task_key,p_action,p_summary,p_urgency,now()+interval '24 hours')
  on conflict(worker,task_key) do nothing returning * into request;
  if request.id is null then
    select * into strict request from private.doug_approvals where worker=p_worker and task_key=p_task_key;
    if (request.action,request.summary,request.urgency) is distinct from (p_action,p_summary,p_urgency)
      then raise exception 'Approval task key is already bound to a different action'; end if;
  elsif request.urgency='critical' then
    insert into private.doug_approval_notices(approval_id,kind,due_at) values (request.id,'initial',now());
  end if;
  return private.doug_approval_public(request);
end;
$$;

create function private.doug_approval_decide(p_id uuid,p_decision text,p_source text,p_actor uuid) returns jsonb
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
  if p_decision='YES' then
    insert into private.doug_approval_continuations(approval_id) values (p_id) on conflict do nothing;
  end if;
  return private.doug_approval_public(request);
end;
$$;

create function public.doug_approval_sms_reply(p_sid text,p_code text,p_decision text) returns boolean
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  select id into target from private.doug_approvals where code=p_code and urgency='critical';
  if target is null then return false; end if;
  insert into private.doug_approval_sms_replies(message_sid,approval_id) values(p_sid,target)
    on conflict(message_sid) do nothing;
  if found then perform private.doug_approval_decide(target,p_decision,'sms',null); end if;
  return true;
end;
$$;

create function public.doug_approvals_list() returns setof jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists (select 1 from public.manager_members where user_id=(select auth.uid()) and role='owner' and active)
    then raise exception 'Owner access required' using errcode='42501'; end if;
  return query select private.doug_approval_public(request)
  from private.doug_approvals request order by
    (request.decision is null and request.expires_at>now()) desc, request.created_at desc limit 100;
end;
$$;

create function public.doug_approvals_decide(p_id uuid,p_decision text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare owner_id uuid := auth.uid();
begin
  if not exists (select 1 from public.manager_members where user_id=owner_id and role='owner' and active)
    then raise exception 'Owner access required' using errcode='42501'; end if;
  return private.doug_approval_decide(p_id,p_decision,'dashboard',owner_id);
end;
$$;

create function public.doug_approval_notice_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  item private.doug_approval_notices;
  request private.doug_approvals;
begin
  select n.* into item from private.doug_approval_notices n join private.doug_approvals a on a.id=n.approval_id
    where n.due_at<=now() and n.resolved_at is null and (n.lease_until is null or n.lease_until<=now())
      and a.decision is null and a.expires_at>now()
    order by n.due_at limit 1 for update of n skip locked;
  if item.approval_id is null then return null; end if;
  update private.doug_approval_notices set lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    where approval_id=item.approval_id and kind=item.kind returning * into item;
  select * into strict request from private.doug_approvals where id=item.approval_id;
  return private.doug_approval_public(request)||jsonb_build_object('lease_id',item.lease_id,'kind',item.kind,
    'event_key',case when item.kind='reminder' then 'approval:reminder:'||item.approval_id
      else 'doug-approval:'||item.approval_id||':initial' end);
end;
$$;

create function public.doug_approval_notice_finish(p_id uuid,p_kind text,p_lease uuid,p_outcome text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update private.doug_approval_notices set resolved_at=now(),outcome=p_outcome
    where approval_id=p_id and kind=p_kind and lease_id=p_lease and resolved_at is null
      and p_outcome in ('sent','failed','uncertain','suppressed');
  if not found then return false; end if;
  if p_kind='initial' and p_outcome='sent' then
    insert into private.doug_approval_notices(approval_id,kind,due_at)
      values (p_id,'reminder',now()+interval '1 hour') on conflict do nothing;
  end if;
  return true;
end;
$$;

create function public.doug_approval_worker_status(p_worker text,p_task_key text) returns jsonb
language sql stable security definer set search_path='' as $$
  select private.doug_approval_public(request) from private.doug_approvals request
    where request.worker=p_worker and request.task_key=p_task_key;
$$;

create function public.doug_approval_worker_claim(p_worker text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare request private.doug_approvals; item private.doug_approval_continuations;
begin
  select c.* into item from private.doug_approval_continuations c join private.doug_approvals a on a.id=c.approval_id
    where a.worker=p_worker and a.decision='YES' and c.completed_at is null and
      (c.lease_until is null or c.lease_until<=now()) order by c.queued_at limit 1 for update of c skip locked;
  if item.approval_id is null then return null; end if;
  update private.doug_approval_continuations set lease_id=gen_random_uuid(),claimed_at=now(),
    lease_until=now()+interval '15 minutes' where approval_id=item.approval_id returning * into item;
  select * into strict request from private.doug_approvals where id=item.approval_id;
  return private.doug_approval_public(request)||jsonb_build_object('lease_id',item.lease_id,
    'lease_until',item.lease_until,'event_key','doug-approval:'||request.id||':continue');
end;
$$;

create function public.doug_approval_worker_finish(p_worker text,p_id uuid,p_lease uuid,p_outcome text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update private.doug_approval_continuations c set completed_at=now(),outcome=p_outcome
    where c.approval_id=p_id and c.lease_id=p_lease and c.completed_at is null and c.lease_until>now()
      and p_outcome in ('completed','blocked','failed')
      and exists(select 1 from private.doug_approvals a where a.id=p_id and a.worker=p_worker);
  return found;
end;
$$;

revoke execute on function private.doug_approval_public(private.doug_approvals),
  private.doug_approval_decide(uuid,text,text,uuid) from public,anon,authenticated,service_role;
revoke execute on function public.doug_approval_create(text,text,text,text,text),public.doug_approval_sms_reply(text,text,text),
  public.doug_approval_notice_claim(),public.doug_approval_notice_finish(uuid,text,uuid,text),
  public.doug_approval_worker_status(text,text),public.doug_approval_worker_claim(text),
  public.doug_approval_worker_finish(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.doug_approval_create(text,text,text,text,text),public.doug_approval_sms_reply(text,text,text),
  public.doug_approval_notice_claim(),public.doug_approval_notice_finish(uuid,text,uuid,text),
  public.doug_approval_worker_status(text,text),public.doug_approval_worker_claim(text),
  public.doug_approval_worker_finish(text,uuid,uuid,text) to service_role;
revoke execute on function public.doug_approvals_list(),public.doug_approvals_decide(uuid,text) from public,anon,service_role;
grant execute on function public.doug_approvals_list(),public.doug_approvals_decide(uuid,text) to authenticated;

create function public.doug_approval_lifestyle(p_key_hash text,p_id uuid default null,p_decision text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_key_hash is null or not exists (
    select 1 from vault.decrypted_secrets where name='doug_approval_lifestyle_key_hash' and decrypted_secret=p_key_hash
  ) then
    raise exception 'Unauthorized Lifestyle 6 request' using errcode='42501';
  end if;
  if p_id is not null then
    return private.doug_approval_decide(p_id,p_decision,'lifestyle',null);
  end if;
  return (select coalesce(jsonb_agg(item),'[]'::jsonb) from (
    select private.doug_approval_public(request) as item from private.doug_approvals request
    order by (request.decision is null and request.expires_at>now()) desc, request.created_at desc limit 100
  ) listing);
end;
$$;

create function public.doug_approval_notice_credentials(p_key_hash text)
returns text language sql security definer set search_path='' as $$
  select ingest.decrypted_secret from vault.decrypted_secrets ingest
  where ingest.name='doug_business_alerts_ingest_key' and exists (
    select 1 from vault.decrypted_secrets worker
    where worker.name='doug_approval_notice_worker_secret'
      and encode(sha256(convert_to(worker.decrypted_secret,'UTF8')),'hex')=p_key_hash
  ) limit 1;
$$;

revoke execute on function public.doug_approval_lifestyle(text,uuid,text),
  public.doug_approval_notice_credentials(text) from public,anon,authenticated;
grant execute on function public.doug_approval_lifestyle(text,uuid,text),
  public.doug_approval_notice_credentials(text) to service_role;

-- Secure runtime schedules this dispatch only after a worker URL and secret have been configured.
select cron.schedule('doug-approval-notice-worker','* * * * *',$worker$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='doug_approval_worker_url' limit 1),
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',s.decrypted_secret),
    body:='{"action":"dispatch_notices"}'::jsonb,timeout_milliseconds:=15000
  )
  from vault.decrypted_secrets s where s.name='doug_approval_notice_worker_secret'
    and exists(select 1 from vault.decrypted_secrets where name='doug_approval_worker_url')
    and exists(
      select 1 from private.doug_approval_notices n join private.doug_approvals a on a.id=n.approval_id
      where n.due_at<=now() and n.resolved_at is null and (n.lease_until is null or n.lease_until<=now())
        and a.decision is null and a.expires_at>now()
    );
$worker$);
