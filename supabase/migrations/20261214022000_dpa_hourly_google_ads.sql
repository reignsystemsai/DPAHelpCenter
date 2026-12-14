create or replace function public.prephub_marketing_attribution()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with recent as (
    select campaign_id, campaign_name, currency, time_zone, synced_at
    from public.dpa_google_ads_daily
    order by synced_at desc, report_date desc
    limit 1
  ), report as (
    select r.*, dates.first_day, dates.through
    from recent r cross join lateral (
      select min(d.report_date) as first_day, max(d.report_date) as through
      from public.dpa_google_ads_daily d
      where d.campaign_id = r.campaign_id and d.synced_at = r.synced_at
    ) dates
  ), bounds as (
    select campaign_id, campaign_name, currency, coalesce(time_zone, 'America/New_York') as time_zone,
      synced_at,
      coalesce(first_day, (now() at time zone 'America/New_York')::date - 30) as first_day,
      coalesce(through, (now() at time zone 'America/New_York')::date - 1) as through,
      coalesce(through = (synced_at at time zone time_zone)::date, false) as includes_partial_day
    from (values (1)) as one(n) left join report on true
  ), leads as (
    select private.prephub_lead_source(l.assessment) as source
    from bounds b
    join public.prephub_leads l on l.created_at >= (b.first_day::timestamp at time zone b.time_zone)
      and l.created_at < ((b.through + 1)::timestamp at time zone b.time_zone)
      and (not b.includes_partial_day or l.created_at <= b.synced_at)
    left join public.lead_operations o on o.lead_id = l.id
    where o.deleted_at is null and o.archived_at is null
      and not private.prephub_report_cohort(l.id)
  ), ads as (
    select sum(d.cost_micros)::numeric / 1000000 as spend, sum(d.clicks) as clicks,
      sum(d.impressions) as impressions, sum(d.conversions) as conversions
    from bounds b join public.dpa_google_ads_daily d on d.campaign_id = b.campaign_id
      and d.synced_at = b.synced_at and d.report_date between b.first_day and b.through
  )
  select jsonb_build_object(
    'from', b.first_day, 'through', b.through, 'time_zone', b.time_zone,
    'includes_partial_day', b.includes_partial_day,
    'synced_at', b.synced_at, 'currency', b.currency, 'campaign', b.campaign_name,
    'spend', a.spend, 'clicks', a.clicks, 'impressions', a.impressions, 'conversions', a.conversions,
    'ctr', a.clicks::numeric / nullif(a.impressions, 0),
    'cpc', a.spend / nullif(a.clicks, 0),
    'cost_per_google_lead', a.spend / nullif(l.google, 0),
    'google', l.google, 'instagram', l.instagram, 'direct', l.direct
  )
  from bounds b cross join ads a cross join (
    select count(*) filter (where source = 'Google') as google,
      count(*) filter (where source = 'Instagram') as instagram,
      count(*) filter (where source = 'Direct/Other') as direct
    from leads
  ) l
  where private.is_manager()
$$;
