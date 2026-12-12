create table private.prephub_instagram_pilot_contacts (
  contact_id text primary key check (contact_id ~ '^[0-9]{1,30}$'),
  ig_username text not null check (ig_username ~ '^[a-zA-Z0-9._]{1,30}$'),
  summary_note_id uuid references public.lead_notes(id) on delete set null,
  unique (summary_note_id)
);
alter table private.prephub_instagram_pilot_contacts enable row level security;
revoke all on private.prephub_instagram_pilot_contacts from public, anon, authenticated;

create function private.prephub_refresh_instagram_pilot_summaries()
returns void
language plpgsql
set search_path = ''
as $$
declare
  pilot record;
  conversation public.ig_dm_conversations;
  note_id uuid;
  note_body text;
begin
  for pilot in
    select p.*, l.id as lead_id, l.first_name, l.last_name,
      l.current_readiness_score, t.conversation_stage
    from private.prephub_instagram_pilot_contacts p
    join public.prephub_leads l on l.id = private.dot_prephub_linked_lead(p.contact_id, true)
    left join public.prephub_dot_ig_agent_thread t on t.contact_id = p.contact_id
    order by p.contact_id
    for update of p
  loop
    -- Seed the CRM identity only from a verified link. A disputed transcript stays on review.
    insert into public.ig_dm_conversations (contact_id, is_test, lead_id, ig_username, match_status)
    values (pilot.contact_id, true, pilot.lead_id, pilot.ig_username, 'linked')
    on conflict (contact_id, is_test) do nothing;

    select * into strict conversation from public.ig_dm_conversations
    where contact_id = pilot.contact_id and is_test for update;

    if conversation.match_status <> 'linked' or conversation.lead_id is distinct from pilot.lead_id then
      continue;
    end if;

    update public.ig_dm_conversations set ig_username = pilot.ig_username
    where id = conversation.id and ig_username is null;

    note_body := concat(
      'Instagram conversation with ', coalesce(nullif(btrim(concat_ws(' ', pilot.first_name, pilot.last_name)), ''), '@' || pilot.ig_username),
      E'\nInstagram: @', pilot.ig_username, ' · Contact ID ', pilot.contact_id,
      case when pilot.current_readiness_score is not null
        then E'\nPREPHUB readiness: ' || pilot.current_readiness_score || '%' end,
      case when pilot.conversation_stage is not null and pilot.conversation_stage <> 'new'
        then E'\nLatest recorded stage: ' || replace(pilot.conversation_stage, '_', ' ') end
    );

    if pilot.summary_note_id is null then
      insert into public.lead_notes (lead_id, body)
      values (pilot.lead_id, note_body) returning id into note_id;
      update private.prephub_instagram_pilot_contacts set summary_note_id = note_id
      where contact_id = pilot.contact_id;
    else
      update public.lead_notes set body = note_body
      where id = pilot.summary_note_id and lead_id = pilot.lead_id and body is distinct from note_body;
    end if;
  end loop;
end;
$$;

revoke execute on function private.prephub_refresh_instagram_pilot_summaries() from public, anon, authenticated;

-- Refresh internal CRM records every quarter hour. Contact eligibility is configured privately.
select cron.schedule('prephub-instagram-pilot-crm-summary', '*/15 * * * *',
  'select private.prephub_refresh_instagram_pilot_summaries()');
