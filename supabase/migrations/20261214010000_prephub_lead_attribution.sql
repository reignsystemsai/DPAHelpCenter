create function private.prephub_lead_source(p_assessment jsonb)
returns text
language sql immutable
set search_path = ''
as $$
  select case
    when nullif(btrim(p_assessment->>'gclid'), '') is not null
      or lower(btrim(p_assessment->>'utm_source')) = 'google' then 'Google'
    when lower(btrim(p_assessment->>'utm_source')) = 'instagram'
      or p_assessment->>'source' in ('Instagram (website)', 'Instagram (ManyChat)', 'Instagram · PREPHUB Live') then 'Instagram'
    else 'Direct/Other'
  end
$$;

create table public.dpa_google_ads_daily (
  campaign_id text not null check (campaign_id ~ '^[0-9]{1,20}$'),
  report_date date not null,
  campaign_name text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  time_zone text not null,
  cost_micros bigint not null check (cost_micros >= 0),
  clicks bigint not null check (clicks >= 0),
  impressions bigint not null check (impressions >= 0),
  conversions numeric not null,
  synced_at timestamptz not null default now(),
  primary key (campaign_id, report_date)
);
alter table public.dpa_google_ads_daily enable row level security;
revoke all on public.dpa_google_ads_daily from public, anon, authenticated;
grant select, insert, update on public.dpa_google_ads_daily to service_role;

create function public.prephub_marketing_attribution()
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
    select campaign_id, campaign_name, currency, time_zone, synced_at,
      (select max(report_date) from public.dpa_google_ads_daily where synced_at = recent.synced_at and campaign_id = recent.campaign_id) as through
    from recent
  ), bounds as (
    select campaign_id, campaign_name, currency, coalesce(time_zone, 'America/New_York') as time_zone,
      synced_at, coalesce(through, (now() at time zone 'America/New_York')::date - 1) as through
    from (values (1)) as one(n) left join report on true
  ), leads as (
    select private.prephub_lead_source(l.assessment) as source
    from bounds b
    join public.prephub_leads l on l.created_at >= ((b.through - 29)::timestamp at time zone b.time_zone)
      and l.created_at < ((b.through + 1)::timestamp at time zone b.time_zone)
    left join public.lead_operations o on o.lead_id = l.id
    where o.deleted_at is null and o.archived_at is null
      and not private.prephub_report_cohort(l.id)
  ), ads as (
    select sum(d.cost_micros)::numeric / 1000000 as spend, sum(d.clicks) as clicks,
      sum(d.impressions) as impressions, sum(d.conversions) as conversions
    from bounds b join public.dpa_google_ads_daily d on d.campaign_id = b.campaign_id
      and d.synced_at = b.synced_at and d.report_date between b.through - 29 and b.through
  )
  select jsonb_build_object(
    'from', b.through - 29, 'through', b.through, 'time_zone', b.time_zone,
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
revoke all on function public.prephub_marketing_attribution() from public, anon, authenticated;
grant execute on function public.prephub_marketing_attribution() to authenticated;


create function public.dpa_google_ads_report_authorized(p_digest text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'dpa_google_ads_report_key_digest' and decrypted_secret = p_digest
  )
$$;
revoke all on function public.dpa_google_ads_report_authorized(text) from public, anon, authenticated;
grant execute on function public.dpa_google_ads_report_authorized(text) to service_role;
