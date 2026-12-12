-- DM-only contacts remain provisional until they match a PREPHUB lead.
-- Store the transcript separately from the preparation and outreach queues.
create table public.ig_dm_conversations (
  id uuid primary key default gen_random_uuid(),
  contact_id text not null check (length(contact_id) between 1 and 128),
  is_test boolean not null,
  lead_id uuid references public.prephub_leads(id) on delete cascade,
  ig_user_id text check (length(ig_user_id) <= 128),
  ig_username text check (length(ig_username) <= 30),
  email text check (length(email) <= 254),
  phone text,
  match_status text not null default 'pending' check (match_status in ('pending', 'linked', 'needs_review')),
  conversation_stage text check (length(conversation_stage) <= 64),
  readiness_score integer check (readiness_score between 0 and 100),
  prep_gaps jsonb check (jsonb_typeof(prep_gaps) = 'array' and length(prep_gaps::text) <= 4000),
  selected_plan text check (length(selected_plan) <= 160),
  start_date date,
  purchase_timeline text check (length(purchase_timeline) <= 500),
  last_dm_at timestamptz,
  handoff boolean not null default false,
  unique (contact_id, is_test),
  check ((match_status = 'linked') = (lead_id is not null))
);
create index ig_dm_conversations_lead_idx on public.ig_dm_conversations (lead_id) where lead_id is not null;

create table public.ig_dm_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ig_dm_conversations(id) on delete cascade,
  event_id text not null check (length(event_id) between 1 and 256),
  direction text not null check (direction in ('inbound', 'outbound')),
  occurred_at timestamptz not null,
  body text not null check (length(body) between 1 and 4000),
  unique (conversation_id, direction, event_id)
);
create index ig_dm_messages_history_idx on public.ig_dm_messages (conversation_id, occurred_at desc, id desc);

alter table public.ig_dm_conversations enable row level security;
alter table public.ig_dm_messages enable row level security;
revoke all on public.ig_dm_conversations, public.ig_dm_messages from public, anon, authenticated;
grant select (id, lead_id, ig_username, conversation_stage, readiness_score, prep_gaps, selected_plan,
  start_date, purchase_timeline, last_dm_at, handoff) on public.ig_dm_conversations to authenticated;
grant select (id, conversation_id, direction, occurred_at, body) on public.ig_dm_messages to authenticated;
grant select, insert, update on public.ig_dm_conversations, public.ig_dm_messages to service_role;

create policy "Managers can read active PREPHUB DM conversations" on public.ig_dm_conversations
  for select to authenticated using (
    (select private.is_manager())
    and lead_id is not null
    and not exists (
      select 1 from public.lead_operations o
      where o.lead_id = ig_dm_conversations.lead_id
        and (o.archived_at is not null or o.deleted_at is not null or o.purging_at is not null)
    )
  );

create policy "Managers can read messages in visible conversations" on public.ig_dm_messages
  for select to authenticated using (
    exists (select 1 from public.ig_dm_conversations c where c.id = ig_dm_messages.conversation_id)
  );

create function public.ig_dm_record_event(p_event jsonb, p_fields jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  event_contact text := nullif(btrim(p_event->>'contact_id'), '');
  event_id text := nullif(btrim(p_event->>'event_id'), '');
  event_direction text := p_event->>'direction';
  event_at timestamptz := (p_event->>'occurred_at')::timestamptz;
  event_test boolean := (p_event->>'is_test')::boolean;
  event_ig_user_id text := nullif(btrim(p_event->>'ig_user_id'), '');
  event_ig_username text := nullif(ltrim(btrim(p_event->>'ig_username'), '@'), '');
  event_email text := nullif(lower(btrim(p_event->>'email')), '');
  event_phone text := private.prephub_e164(p_event->>'phone');
  saved public.ig_dm_conversations;
  message_id uuid;
  matches uuid[];
  matched_lead uuid;
  resolution_status text;
  fresh_inbound boolean;
begin
  if event_contact is null or event_id is null or event_at is null
    or event_direction is null or event_direction not in ('inbound', 'outbound')
    or jsonb_typeof(p_event->'is_test') is distinct from 'boolean'
    or jsonb_typeof(p_fields) is distinct from 'object'
    or event_at > now() + interval '5 minutes' then
    raise exception 'Invalid Instagram DM event' using errcode = '22023';
  end if;

  insert into public.ig_dm_conversations (contact_id, is_test)
  values (event_contact, event_test) on conflict (contact_id, is_test) do nothing;

  select * into strict saved from public.ig_dm_conversations
  where contact_id = event_contact and is_test = event_test for update;

  insert into public.ig_dm_messages (conversation_id, event_id, direction, occurred_at, body)
  values (saved.id, event_id, event_direction, event_at, p_event->>'body')
  on conflict on constraint ig_dm_messages_conversation_id_direction_event_id_key do nothing
  returning id into message_id;

  if message_id is null then
    return jsonb_build_object('status', saved.match_status, 'lead_id', saved.lead_id, 'duplicate', true);
  end if;

  -- Reuse the lock used by ManyChat intake while resolving identity against it.
  perform pg_advisory_xact_lock(24560, 1793);
  select array_agg(l.id order by l.id) into matches
  from public.prephub_leads l
  where (
    l.lead_id like 'DPA-MC-TEST-%'
    or coalesce(l.assessment#>>'{manychat,is_test}' = 'true', false)
    or coalesce(l.assessment#>>'{test_cohort,is_test}' = 'true', false)
    or coalesce(l.assessment->>'owner_test' = 'true', false)
  ) = event_test
  and (
    lower(btrim(l.email)) in (saved.email, event_email)
    or (l.assessment ? 'manychat' and l.assessment#>>'{manychat,ig_user_id}' in (saved.ig_user_id, event_ig_user_id))
    or (l.assessment ? 'manychat' and l.assessment#>>'{manychat,manychat_contact_id}' = event_contact)
    or (l.phone <> '' and private.prephub_e164(l.phone) in (saved.phone, event_phone))
    or l.id = saved.lead_id
  );

  resolution_status := 'pending';
  if saved.match_status = 'needs_review'
    or cardinality(matches) > 1
    or (saved.email is not null and event_email is not null and saved.email <> event_email)
    or (saved.phone is not null and event_phone is not null and saved.phone <> event_phone)
    or (saved.ig_user_id is not null and event_ig_user_id is not null and saved.ig_user_id <> event_ig_user_id)
    or exists (
      select 1 from public.lead_operations o where o.lead_id = matches[1]
        and (o.archived_at is not null or o.deleted_at is not null or o.purging_at is not null)
    ) then
    resolution_status := 'needs_review';
  elsif cardinality(matches) = 1 then
    matched_lead := matches[1];
    resolution_status := 'linked';
  end if;

  fresh_inbound := event_direction = 'inbound' and (saved.last_dm_at is null or event_at >= saved.last_dm_at);
  update public.ig_dm_conversations c set
    lead_id = matched_lead,
    match_status = resolution_status,
    ig_user_id = coalesce(c.ig_user_id, event_ig_user_id),
    ig_username = case when fresh_inbound then coalesce(event_ig_username, c.ig_username) else c.ig_username end,
    email = coalesce(c.email, event_email),
    phone = coalesce(c.phone, event_phone),
    conversation_stage = case when fresh_inbound then coalesce(p_fields->>'conversation_stage', c.conversation_stage) else c.conversation_stage end,
    readiness_score = case when fresh_inbound then coalesce((p_fields->>'readiness_score')::integer, c.readiness_score) else c.readiness_score end,
    prep_gaps = case when fresh_inbound then coalesce(nullif(p_fields->'prep_gaps', 'null'::jsonb), c.prep_gaps) else c.prep_gaps end,
    selected_plan = case when fresh_inbound then coalesce(p_fields->>'selected_plan', c.selected_plan) else c.selected_plan end,
    start_date = case when fresh_inbound then coalesce((p_fields->>'start_date')::date, c.start_date) else c.start_date end,
    purchase_timeline = case when fresh_inbound then coalesce(p_fields->>'purchase_timeline', c.purchase_timeline) else c.purchase_timeline end,
    last_dm_at = case when fresh_inbound then event_at else c.last_dm_at end,
    handoff = c.handoff or resolution_status = 'needs_review' or (fresh_inbound and coalesce((p_fields->>'handoff')::boolean, false))
  where c.id = saved.id;

  return jsonb_build_object('status', resolution_status, 'lead_id', matched_lead, 'duplicate', false);
end;
$$;

revoke all on function public.ig_dm_record_event(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ig_dm_record_event(jsonb, jsonb) to service_role;
