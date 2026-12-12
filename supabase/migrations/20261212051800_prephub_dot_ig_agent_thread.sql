create table public.prephub_dot_ig_agent_thread (
  contact_id text primary key check (contact_id = '1410084545'),
  revision bigint not null default 0,
  history jsonb not null default '[]'::jsonb check (jsonb_typeof(history) = 'array'),
  fields jsonb not null default '{}'::jsonb check (jsonb_typeof(fields) = 'object'),
  opener_sent boolean not null default false,
  handoff boolean not null default false,
  timer_started_at timestamptz,
  last_inbound_at timestamptz
);

alter table public.prephub_dot_ig_agent_thread enable row level security;
revoke all on public.prephub_dot_ig_agent_thread from public, anon, authenticated;
grant select, insert, update on public.prephub_dot_ig_agent_thread to service_role;

create function public.prephub_read_dot_ig_agent(p_contact text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  saved public.prephub_dot_ig_agent_thread;
  prior public.prephub_dot_ig_test_opener;
begin
  if p_contact is distinct from '1410084545' then
    raise exception 'Invalid test contact' using errcode = '22023';
  end if;
  select * into saved from public.prephub_dot_ig_agent_thread where contact_id = p_contact;
  if found then return to_jsonb(saved); end if;

  select * into prior from public.prephub_dot_ig_test_opener where contact_id = p_contact;
  return jsonb_build_object(
    'revision', 0, 'history', '[]'::jsonb,
    'fields', jsonb_strip_nulls(jsonb_build_object('state', prior.state)),
    'opener_sent', prior.opener_claimed_at is not null, 'handoff', false,
    'timer_started_at', prior.question_at, 'last_inbound_at', prior.last_inbound_at
  );
end;
$$;

create function public.prephub_commit_dot_ig_agent(
  p_contact text, p_revision bigint, p_event text, p_inbound_at timestamptz,
  p_inbound text, p_reply text, p_fields jsonb, p_opener boolean,
  p_handoff boolean, p_start_timer boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  prior jsonb;
  saved public.prephub_dot_ig_agent_thread;
  turn_at timestamptz := statement_timestamp();
  start_timer boolean;
begin
  if p_contact is distinct from '1410084545' or p_revision is null
     or p_event is null or p_event not in ('inbound','timeout')
     or jsonb_typeof(p_fields) is distinct from 'object'
     or p_opener is null or p_handoff is null or p_start_timer is null
     or (p_event = 'inbound' and (p_inbound_at is null or p_inbound_at > turn_at or coalesce(p_inbound, '') = '')) then
    raise exception 'Invalid test conversation turn' using errcode = '22023';
  end if;

  prior := public.prephub_read_dot_ig_agent(p_contact);
  insert into public.prephub_dot_ig_agent_thread (
    contact_id, fields, opener_sent, timer_started_at, last_inbound_at
  ) values (
    p_contact, prior->'fields', (prior->>'opener_sent')::boolean,
    (prior->>'timer_started_at')::timestamptz, (prior->>'last_inbound_at')::timestamptz
  ) on conflict (contact_id) do nothing;
  select * into strict saved from public.prephub_dot_ig_agent_thread where contact_id = p_contact for update;

  if saved.revision <> p_revision then
    return jsonb_build_object('status', 'conflict');
  end if;
  if (p_opener and saved.opener_sent) or saved.handoff
     or (p_event = 'timeout' and (saved.opener_sent or saved.timer_started_at is null
           or saved.last_inbound_at is null or saved.last_inbound_at > saved.timer_started_at
           or turn_at < saved.timer_started_at + interval '2 hours'
           or turn_at >= saved.last_inbound_at + interval '24 hours')) then
    return jsonb_build_object('status', 'suppressed');
  end if;
  if p_event = 'inbound' and (p_inbound_at <= turn_at - interval '24 hours'
    or (saved.last_inbound_at is not null and p_inbound_at < saved.last_inbound_at)) then
    return jsonb_build_object('status', 'suppressed');
  end if;
  start_timer := p_event = 'inbound' and p_start_timer and not saved.opener_sent
    and not p_opener and not p_handoff and saved.timer_started_at is null;

  update public.prephub_dot_ig_agent_thread
    set revision = revision + 1,
        fields = fields || p_fields,
        history = history
          || case when p_event = 'inbound' then jsonb_build_array(jsonb_build_object('role','user','content',p_inbound)) else '[]'::jsonb end
          || case when coalesce(p_reply,'') <> '' then jsonb_build_array(jsonb_build_object('role','assistant','content',p_reply)) else '[]'::jsonb end,
        opener_sent = opener_sent or p_opener,
        handoff = handoff or p_handoff,
        timer_started_at = case when p_event = 'timeout' then null when start_timer then p_inbound_at else timer_started_at end,
        last_inbound_at = case when p_event = 'inbound' then p_inbound_at else last_inbound_at end
  where contact_id = p_contact;

  return jsonb_build_object('status','committed','start_timer',start_timer);
end;
$$;

revoke all on function public.prephub_read_dot_ig_agent(text) from public, anon, authenticated;
revoke all on function public.prephub_commit_dot_ig_agent(text,bigint,text,timestamptz,text,text,jsonb,boolean,boolean,boolean) from public, anon, authenticated;
grant execute on function public.prephub_read_dot_ig_agent(text) to service_role;
grant execute on function public.prephub_commit_dot_ig_agent(text,bigint,text,timestamptz,text,text,jsonb,boolean,boolean,boolean) to service_role;
