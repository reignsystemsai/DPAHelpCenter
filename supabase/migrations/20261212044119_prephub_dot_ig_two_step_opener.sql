-- The test handle has no PREPHUB lead. Keep its selected state in the test
-- conversation state inside PREPHUB without touching the real lead table.
create table public.prephub_dot_ig_test_opener (
  contact_id text primary key check (contact_id = '1410084545'),
  question_at timestamptz not null,
  last_inbound_at timestamptz not null,
  last_message_hash text not null check (last_message_hash ~ '^[0-9a-f]{64}$'),
  opener_claimed_at timestamptz,
  state text check (state in ('FL', 'GA'))
);

alter table public.prephub_dot_ig_test_opener enable row level security;
revoke all on public.prephub_dot_ig_test_opener from public, anon, authenticated;
grant select, insert, update on public.prephub_dot_ig_test_opener to service_role;

create function public.prephub_advance_dot_test_opener(
  p_contact text, p_event text, p_message_hash text, p_state text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  observed_at timestamptz := statement_timestamp();
  saved public.prephub_dot_ig_test_opener;
begin
  if p_contact is distinct from '1410084545' or p_event is null
     or p_event not in ('inbound', 'timeout')
     or (p_event = 'inbound' and coalesce(p_message_hash, '') !~ '^[0-9a-f]{64}$')
     or (p_state is not null and p_state not in ('FL', 'GA'))
     or (p_event = 'timeout' and (p_message_hash is not null or p_state is not null)) then
    raise exception 'Invalid Dot opener event' using errcode = '22023';
  end if;

  if p_event = 'inbound' then
    insert into public.prephub_dot_ig_test_opener (
      contact_id, question_at, last_inbound_at, last_message_hash
    ) values (p_contact, observed_at, observed_at, p_message_hash)
    on conflict (contact_id) do nothing
    returning * into saved;

    if found then
      return jsonb_build_object('action', 'ask_state');
    end if;
  end if;

  select * into saved
  from public.prephub_dot_ig_test_opener
  where contact_id = p_contact
  for update;

  if not found then
    return jsonb_build_object('action', 'none');
  end if;

  if p_event = 'timeout' then
    if saved.opener_claimed_at is not null or observed_at < saved.question_at + interval '2 hours'
       or observed_at >= saved.last_inbound_at + interval '24 hours' then
      return jsonb_build_object('action', 'none');
    end if;

    update public.prephub_dot_ig_test_opener
    set opener_claimed_at = observed_at
    where contact_id = p_contact;
    return jsonb_build_object('action', 'assessment');
  end if;

  if p_message_hash = saved.last_message_hash then
    return jsonb_build_object('action', 'none');
  end if;

  update public.prephub_dot_ig_test_opener
  set last_inbound_at = observed_at,
      last_message_hash = p_message_hash,
      state = coalesce(state, p_state),
      opener_claimed_at = coalesce(opener_claimed_at, observed_at)
  where contact_id = p_contact
  returning state into saved.state;

  return jsonb_build_object(
    'action', case when saved.opener_claimed_at is null then 'assessment' else 'follow_up' end,
    'state', saved.state
  );
end;
$function$;

revoke all on function public.prephub_advance_dot_test_opener(text, text, text, text) from public, anon, authenticated;
grant execute on function public.prephub_advance_dot_test_opener(text, text, text, text) to service_role;
