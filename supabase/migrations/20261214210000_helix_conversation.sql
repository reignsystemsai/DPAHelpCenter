create table private.doug_helix_turns (
  ticket_id uuid primary key references private.doug_worker_tickets(id) on delete cascade,
  answer text not null check (char_length(answer) between 1 and 2000),
  kind text not null check (kind in ('reply', 'dispatch')),
  sms_state text not null check (sms_state in ('unused', 'pending', 'uncertain', 'accepted', 'failed', 'suppressed')),
  provider_sid text,
  answered_at timestamptz not null default now()
);

alter table private.doug_helix_turns enable row level security;

create function public.doug_helix_conversation(p_key text, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  ticket private.doug_worker_tickets;
  event_id uuid;
  message text := btrim(p_data->>'answer');
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  if coalesce(p_data->>'ticket_id', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  then return null; end if;
  event_id := (p_data->>'ticket_id')::uuid;

  select * into ticket
  from private.doug_worker_tickets
  where id = event_id and (
    source in ('sms', 'voice') or (source = 'lifestyle' and source_event like 'helix:%')
  );
  if not found then return jsonb_build_object('status', 'not_owner_turn'); end if;

  if p_action = 'conversation_history' then
    return jsonb_build_object('status', 'owner_turn', 'history', (
      select coalesce(jsonb_agg(jsonb_build_object('request', h.request, 'answer', h.answer)
        order by h.created_at, h.id), '[]'::jsonb)
      from (
        select old.id, old.request, old.created_at, turns.answer
        from private.doug_helix_turns turns
        join private.doug_worker_tickets old on old.id = turns.ticket_id
        where (old.created_at, old.id) < (ticket.created_at, ticket.id)
        order by old.created_at desc, old.id desc limit 8
      ) h
    ));
  end if;

  if p_action not in ('conversation_reply', 'conversation_dispatch')
    or message is null or char_length(message) not between 1 and 2000 then return null; end if;

  -- A reply can resolve only an unclaimed owner turn. A dispatch record can
  -- follow only a completed parent after the existing router created work.
  if p_action = 'conversation_reply' then
    update private.doug_worker_tickets
    set state = 'completed', assigned_agent = 'helix', progress = left(message, 450), updated_at = now()
    where id = event_id and state = 'queued' and assigned_agent in ('helix', 'dispatcher');
  else
    perform 1 from private.doug_worker_tickets
    where id = event_id and state = 'completed' and assigned_agent = 'helix';
  end if;
  if not found then return jsonb_build_object('status', 'skipped'); end if;

  insert into private.doug_helix_turns(ticket_id, answer, kind, sms_state)
  values (event_id, message, case when p_action = 'conversation_reply' then 'reply' else 'dispatch' end,
    case when ticket.source in ('sms', 'voice') then 'pending' else 'unused' end)
  on conflict (ticket_id) do nothing;
  return jsonb_build_object('status', case when found then 'recorded' else 'skipped' end);
end;
$$;

create function public.doug_helix_claim_turn_text()
returns jsonb language sql security definer set search_path to '' as $$
  with claimed as (
    update private.doug_helix_turns set sms_state = 'uncertain'
    where ticket_id = (
      select ticket_id from private.doug_helix_turns where sms_state = 'pending'
      order by answered_at, ticket_id limit 1 for update skip locked
    )
    returning ticket_id, answer
  )
  select to_jsonb(claimed) from claimed;
$$;

create function public.doug_helix_finish_turn_text(p_id uuid, p_status text, p_sid text)
returns void language sql security definer set search_path to '' as $$
  update private.doug_helix_turns set sms_state = p_status, provider_sid = p_sid
  where ticket_id = p_id and sms_state = 'uncertain'
    and (
      (p_status = 'accepted' and p_sid ~ '^SM[0-9A-Fa-f]{32}$')
      or (p_status in ('failed', 'suppressed') and p_sid is null)
    );
$$;

revoke execute on function public.doug_helix_conversation(text,text,jsonb),
  public.doug_helix_claim_turn_text(), public.doug_helix_finish_turn_text(uuid,text,text)
from public, anon, authenticated;
grant execute on function public.doug_helix_conversation(text,text,jsonb),
  public.doug_helix_claim_turn_text(), public.doug_helix_finish_turn_text(uuid,text,text)
to service_role;
