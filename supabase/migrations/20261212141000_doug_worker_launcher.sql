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

create function private.doug_worker_log_terminal()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.state in ('completed', 'blocked', 'failed') and new.state is distinct from old.state then
    insert into public.doug_business_alerts(event_key, kind, source, summary, next_step, sms_status)
    values ('launcher:' || new.id || ':' || new.state, new.state, 'Worker Launcher',
      'Worker ticket ' || new.id || ' ' || new.state || '.',
      'Review the ticket in the private worker queue.', 'logged')
    on conflict (event_key) do nothing;
  end if;
  return new;
end;
$$;
create trigger doug_worker_log_terminal after update of state on private.doug_worker_tickets
for each row execute function private.doug_worker_log_terminal();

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

revoke execute on function private.doug_worker_ticket_intake(text,text,text,text),
  private.doug_worker_log_terminal() from public, anon, authenticated, service_role;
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
