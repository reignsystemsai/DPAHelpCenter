create or replace view private.manager_engagement_ladder as
with evidence as (
  select lead_id, level::integer, reached_at from private.manager_engagement_milestones
  union all
  select c.lead_id, 1, m.occurred_at
  from public.ig_dm_conversations c
  join public.ig_dm_messages m on m.conversation_id = c.id
  where c.lead_id is not null and m.direction = 'inbound'
  union all
  select lead_id, 1, received_at from private.manychat_requests
  where lead_id is not null and http_status between 200 and 299
  union all
  select j.lead_id, 2, c.clicked_at
  from private.prephub_journey_clicks c
  join private.prephub_journey_links j on j.token_hash = c.token_hash
  where c.action in ('application', 'workshop')
  union all
  select lead_id, 2, clicked_at from private.prephub_application_referrals
  union all
  select r.lead_record, 3, r.received_at from private.prephub_intake_receipts r
  where r.saved_at is not null
  union all
  select l.id, 3, l.created_at from public.prephub_leads l
  where l.assessment ? 'readiness_score'
    and not exists (
      select 1 from private.prephub_intake_receipts r
      where r.lead_record = l.id and r.saved_at is not null
    )
  union all
  -- Imported assessments store a score and submission date on the lead.
  select l.id, 3, l.created_at from public.prephub_leads l
  where l.assessment->'historical_import' = 'true'::jsonb
    and l.initial_readiness_score > 0
    and l.route ~ '^(credit|dti|job|taxes)_review(\|(credit|dti|job|taxes)_review)*$'
    and not exists (
      select 1 from private.prephub_intake_receipts r
      where r.lead_record = l.id and r.saved_at is not null
    )
  union all
  -- A self-reported Instagram assessment proves a response. A scored website
  -- readiness form has separate evidence and remains a distinct milestone.
  select l.id, 1,
    case when pg_input_is_valid(l.assessment->>'readiness_reported_at', 'timestamp with time zone')
      then (l.assessment->>'readiness_reported_at')::timestamptz else l.created_at end
  from public.prephub_leads l
  where l.assessment->>'submit_type' = 'instagram_dm_assessment'
    and nullif(l.assessment#>>'{manychat,manychat_contact_id}', '') is not null
  union all
  select id, 4, claimed_at from public.prephub_leads
  union all
  select lead_id, 4, seen_at from public.prephub_page_presence
  union all
  select lead_id, 4, completed_at from public.preparation_tasks
  union all
  select lead_id, 5, started_at from public.prephub_application_access
  union all
  select lead_id, 5, occurred_at from public.prephub_application_audit where event = 'created'
  union all
  select lead_id, 6, submitted_at from public.prephub_applications
), first_evidence as (
  select lead_id, level, min(reached_at) as reached_at
  from evidence
  where lead_id is not null and reached_at is not null
  group by lead_id, level
)
select distinct on (lead_id) lead_id, level, reached_at
from first_evidence
order by lead_id, level desc;

grant execute on function public.manager_engagement_ladder(uuid[]) to authenticated;

create function public.manager_engagement_ladder_counts()
returns table (level integer, lead_count bigint)
language sql stable security definer
set search_path = ''
as $$
  with counts as (
    select coalesce(e.level, 0) as level, count(*) as lead_count
    from public.prephub_leads l
    left join public.lead_operations o on o.lead_id = l.id
    left join private.manager_engagement_ladder e on e.lead_id = l.id
    where o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
    group by coalesce(e.level, 0)
  )
  select levels.level, coalesce(c.lead_count, 0)
  from generate_series(0, 8) as levels(level)
  left join counts c on c.level = levels.level
  where (select private.is_manager())
  order by levels.level
$$;
revoke all on function public.manager_engagement_ladder_counts() from public, anon, authenticated;
grant execute on function public.manager_engagement_ladder_counts() to authenticated;
