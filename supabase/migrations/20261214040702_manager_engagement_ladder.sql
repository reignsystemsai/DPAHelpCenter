create table private.manager_engagement_milestones (
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  level smallint not null check (level between 1 and 8),
  reached_at timestamptz not null default now(),
  primary key (lead_id, level)
);

create view private.manager_engagement_ladder as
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

create function public.manager_engagement_ladder(p_lead_ids uuid[])
returns table (lead_id uuid, level integer, reached_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select l.lead_id, l.level, l.reached_at
  from private.manager_engagement_ladder l
  where (select private.is_manager())
    and cardinality(p_lead_ids) between 1 and 1000
    and l.lead_id = any(p_lead_ids)
$$;
revoke all on function public.manager_engagement_ladder(uuid[]) from public, anon, authenticated;
grant execute on function public.manager_engagement_ladder(uuid[]) to authenticated;

-- Presence heartbeats replace seen_at. Retain the first proven date independently.
create function private.manager_ladder_record_presence()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.manager_engagement_milestones (lead_id, level, reached_at)
  values (new.lead_id, 4, least(new.seen_at, old.seen_at))
  on conflict (lead_id, level) do nothing;
  return new;
end;
$$;
revoke all on function private.manager_ladder_record_presence() from public;
create trigger manager_ladder_record_presence
after insert or update on public.prephub_page_presence
for each row execute function private.manager_ladder_record_presence();
