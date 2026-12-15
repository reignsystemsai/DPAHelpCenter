create or replace function private.prephub_lead_source(p_assessment jsonb)
returns text language sql immutable set search_path = '' as $$
  select case
    when nullif(btrim(p_assessment#>>'{manychat,manychat_contact_id}'), '') is not null
      and p_assessment#>>'{manychat,is_test}' is distinct from 'true' then 'Instagram'
    when coalesce(nullif(btrim(p_assessment->>'gclid'), ''), nullif(btrim(p_assessment->>'gbraid'), ''),
      nullif(btrim(p_assessment->>'wbraid'), '')) is not null
      or lower(btrim(p_assessment->>'utm_source')) in ('google', 'google_ads', 'googleads') then 'Google'
    when lower(btrim(p_assessment->>'utm_source')) in ('instagram', 'ig', 'instagram.com')
      or p_assessment->>'source' in ('Instagram (website)', 'Instagram (ManyChat)', 'Instagram · PREPHUB Live')
      or (nullif(btrim(p_assessment->>'utm_source'), '') is null
        and lower(p_assessment->>'referrer') ~ '^https?://([a-z0-9-]+\.)*instagram\.com(/|$)') then 'Instagram'
    else 'Shared / Direct'
  end
$$;

create function private.prephub_reporting_source(assessment jsonb)
returns text language sql immutable set search_path = '' as $$
  select case private.prephub_lead_source(assessment)
    when 'Google' then 'Google'
    when 'Instagram' then 'Instagram'
    else case when lower(btrim(assessment->>'utm_source')) in ('shared', 'shared_link', 'shared-link', 'share')
      then 'Shared link' else 'Unattributed' end
  end
$$;

-- Verify against saved website evidence. Keep the original UTM and referrer intact.
update public.prephub_leads l
set assessment = l.assessment || '{"source":"Instagram (website)"}'::jsonb
where l.assessment->>'source' in ('DPA Help Center Desktop Funnel', 'DPA Help Center')
  and private.prephub_reporting_source(l.assessment) = 'Instagram'
  and not private.prephub_report_cohort(l.id)
  and not exists (
    select 1 from public.lead_operations o where o.lead_id = l.id
      and coalesce(o.archived_at, o.deleted_at, o.purging_at) is not null
  );

create table private.prephub_instagram_spend (
  period daterange primary key,
  cents bigint not null check (cents between 0 and 999999999),
  entered_by uuid not null,
  updated_at timestamptz not null default now(),
  exclude using gist (period with &&)
);
revoke all on private.prephub_instagram_spend from public, anon, authenticated;

create function public.manager_save_prephub_instagram_spend(p_from date, p_through date, p_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_manager(), false) then raise exception 'Manager access required' using errcode = '42501'; end if;
  if p_from is null or p_through is null or p_through - p_from not between 0 and 366
    or p_through > (now() at time zone 'America/New_York')::date
    or p_cents is null or p_cents not between 0 and 999999999 then
    raise exception 'Enter a valid date range and USD amount';
  end if;
  insert into private.prephub_instagram_spend(period, cents, entered_by)
  values (daterange(p_from, p_through + 1), p_cents, auth.uid())
  on conflict (period) do update set cents=excluded.cents, entered_by=excluded.entered_by, updated_at=now();
exception when exclusion_violation then
  raise exception 'This overlaps a saved Instagram spend period. Edit the original period or choose dates that do not overlap.';
end
$$;

create function public.manager_prephub_acquisition(p_from date, p_through date)
returns jsonb language sql stable security definer set search_path = '' as $$
  with bounds as (
    select daterange(p_from, p_through + 1) period
    where (select private.is_manager()) and p_through - p_from between 0 and 366
  ), leads as (
    select private.prephub_reporting_source(l.assessment) source
    from bounds b join public.prephub_leads l on
      l.created_at >= (lower(b.period)::timestamp at time zone 'America/New_York')
      and l.created_at < (upper(b.period)::timestamp at time zone 'America/New_York')
    left join public.lead_operations o on o.lead_id=l.id
    where o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
  ), counts as (
    select count(*) filter (where source='Google') google, count(*) filter (where source='Instagram') instagram,
      count(*) filter (where source='Shared link') shared, count(*) filter (where source='Unattributed') unattributed
    from leads
  ), ads as (
    select sum(d.cost_micros)::numeric / 1000000 spend, count(distinct d.report_date) days,
      case when count(distinct d.currency)=1 then min(d.currency) end currency, max(d.synced_at) synced_at
    from bounds b join public.dpa_google_ads_daily d on d.report_date <@ b.period
    where d.time_zone='America/New_York'
  ), social as (
    select sum(s.cents)::numeric / 100 spend, coalesce(sum(upper(s.period) - lower(s.period)),0) days,
      max(s.cents) filter (where s.period=b.period) exact_cents
    from bounds b join private.prephub_instagram_spend s on s.period <@ b.period
  )
  select jsonb_build_object('days', upper(b.period)-lower(b.period),
    'google',jsonb_build_object('leads',c.google,'spend',a.spend,'days',a.days,'currency',a.currency,'synced_at',a.synced_at),
    'instagram',jsonb_build_object('leads',c.instagram,'spend',s.spend,'days',s.days,'currency','USD','exact_cents',s.exact_cents),
    'shared',c.shared,'unattributed',c.unattributed)
  from bounds b cross join counts c cross join ads a cross join social s
$$;

create function public.manager_prephub_nurture_milestones()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',l.id, 'source',private.prephub_reporting_source(l.assessment),
    'application',case when coalesce(a.submitted_at,o.application_submitted_at) is not null then 'Submitted'
      when a.lead_id is not null or access.lead_id is not null or o.app_started then 'Started' end,
    'call_at',b.slot, 'call_completed',b.completed_at,
    'handoff',exists (select 1 from public.daisy_crm_actions d where d.lead_id=l.id
      and coalesce(d.result->>'doug_transfer_status',d.result->>'transfer_result') in ('bridged','answered'))
      or coalesce(o.pipeline_stage not in ('','New Leads'),false)
  )), '[]'::jsonb)
  from public.prephub_leads l
  left join public.lead_operations o on o.lead_id=l.id
  left join public.prephub_applications a on a.lead_id=l.id
  left join public.prephub_application_access access on access.lead_id=l.id
  left join private.doug_live_bookings b on b.lead_id=l.id
  where (select private.is_manager()) and o.archived_at is null and o.deleted_at is null and o.purging_at is null
$$;

revoke all on function public.manager_save_prephub_instagram_spend(date,date,bigint),
  public.manager_prephub_acquisition(date,date), public.manager_prephub_nurture_milestones() from public, anon, authenticated;
grant execute on function public.manager_save_prephub_instagram_spend(date,date,bigint),
  public.manager_prephub_acquisition(date,date), public.manager_prephub_nurture_milestones() to authenticated;
