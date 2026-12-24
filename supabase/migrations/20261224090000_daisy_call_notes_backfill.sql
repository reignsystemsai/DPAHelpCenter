-- Automatic Daisy calls were never written to the lead's record: the save step
-- stopped on calls that carry a script id instead of the script's words.
-- Put the missing call entry and call note on those records. Existing rows stay as they are.
with missed as (
  select a.id, a.lead_id, a.created_by, a.provider_id, a.result as r,
    coalesce(a.executed_at, a.created_at) as called_at,
    a.result->>'call_status' as call_status,
    coalesce(nullif(nullif(a.result->>'summary', ''), 'Call queued'), 'Call ' || (a.result->>'call_status')) as summary
  from public.daisy_crm_actions a
  join public.prephub_leads l on l.id = a.lead_id
  where a.kind = 'call' and not (a.payload ? 'content') and a.provider_id is not null
    and a.result->>'call_status' in ('completed', 'no-answer', 'busy', 'failed', 'canceled')
), logged as (
  insert into public.lead_communications
    (id, lead_id, channel, direction, provider, template_key, subject, summary, status,
     provider_message_id, metadata, occurred_at)
  select id, lead_id, 'call', 'outbound', 'helux_manager', 'daisy_manager_call', 'Daisy follow-up call',
    summary,
    case call_status when 'completed' then 'completed' when 'canceled' then 'canceled' else 'failed' end,
    provider_id,
    jsonb_build_object('provider_call_status', call_status, 'daisy_action_id', id,
      'outcome', r->>'outcome', 'next_action', r->>'next_action',
      'recording_available', coalesce(r->>'recording_status', '') = 'completed',
      'transcript_turns', jsonb_array_length(coalesce(r->'transcript', '[]'::jsonb)), 'backfilled', true),
    called_at
  from missed
  on conflict do nothing
)
insert into public.lead_notes (id, lead_id, author_user_id, body, created_at)
select id, lead_id, created_by,
  'Daisy call · ' || coalesce(nullif(r->>'outcome', ''), call_status) || E'\n' ||
  case when jsonb_typeof(r->'summary_bullets') = 'array' and jsonb_array_length(r->'summary_bullets') > 0
    then (select string_agg('• ' || b, E'\n') from jsonb_array_elements_text(r->'summary_bullets') b)
    else '• ' || summary end,
  called_at
from missed
on conflict do nothing;
