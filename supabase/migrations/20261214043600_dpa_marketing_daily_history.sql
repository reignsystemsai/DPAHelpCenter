create table private.dpa_marketing_daily_snapshots (
  report_day date primary key,
  time_zone text not null,
  google_leads integer not null,
  instagram_leads integer not null,
  direct_leads integer not null,
  google_cost_micros bigint,
  google_clicks bigint,
  currency text,
  campaign_id text,
  ads_synced_at timestamptz,
  captured_at timestamptz not null default now()
);

create function private.dpa_capture_trend_days(p_days integer default 30)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  campaign public.dpa_google_ads_daily%rowtype;
  tz text;
  cutoff date;
  rows_written integer;
begin
  if not pg_try_advisory_xact_lock(59212042) then return 0; end if;
  if p_days is null or p_days not between 1 and 30 then raise exception 'Select 1 to 30 days'; end if;
  select * into campaign from public.dpa_google_ads_daily
    order by synced_at desc,report_date desc limit 1;
  tz:=coalesce(campaign.time_zone,'America/New_York');
  cutoff:=(now() at time zone tz)::date;
  with days as (
    select cutoff-offset_days.i as report_day from generate_series(1,p_days) offset_days(i)
  ), real_leads as (
    select (l.created_at at time zone tz)::date as report_day, private.prephub_lead_source(l.assessment) as source
    from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    where l.created_at>=(cutoff-p_days)::timestamp at time zone tz
      and l.created_at<cutoff::timestamp at time zone tz
      and private.dot_lead_tracking_is_real(l)
      and o.purging_at is null
  ), counts as (
    select report_day,count(*) filter(where source='Google') as google_leads,
      count(*) filter(where source='Instagram') as instagram_leads,
      count(*) filter(where source not in ('Google','Instagram')) as direct_leads
    from real_leads group by report_day
  )
  insert into private.dpa_marketing_daily_snapshots as s (
    report_day,time_zone,google_leads,instagram_leads,direct_leads,
    google_cost_micros,google_clicks,currency,campaign_id,ads_synced_at
  )
  select d.report_day,tz,coalesce(n.google_leads,0),coalesce(n.instagram_leads,0),coalesce(n.direct_leads,0),
    a.cost_micros,a.clicks,a.currency,a.campaign_id,a.synced_at
  from days d left join counts n using(report_day)
  left join public.dpa_google_ads_daily a on a.report_date=d.report_day and a.campaign_id=campaign.campaign_id
  on conflict (report_day) do update set
    time_zone=excluded.time_zone,
    google_leads=case when s.time_zone=excluded.time_zone then s.google_leads else excluded.google_leads end,
    instagram_leads=case when s.time_zone=excluded.time_zone then s.instagram_leads else excluded.instagram_leads end,
    direct_leads=case when s.time_zone=excluded.time_zone then s.direct_leads else excluded.direct_leads end,
    google_cost_micros=coalesce(excluded.google_cost_micros,s.google_cost_micros),
    google_clicks=coalesce(excluded.google_clicks,s.google_clicks),
    currency=coalesce(excluded.currency,s.currency),
    campaign_id=coalesce(excluded.campaign_id,s.campaign_id),
    ads_synced_at=coalesce(excluded.ads_synced_at,s.ads_synced_at)
  where s.time_zone is distinct from excluded.time_zone
    or excluded.ads_synced_at is not null and (
      s.ads_synced_at is null or excluded.ads_synced_at>s.ads_synced_at
    );
  get diagnostics rows_written = row_count;
  return rows_written;
end;
$$;

create function public.manager_marketing_trend(p_days integer default 30)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(s) order by s.day),'[]') from (
    select report_day as day,time_zone,google_leads as google,instagram_leads as instagram,
      direct_leads as direct,google_cost_micros::numeric/1000000 as spend,google_clicks as clicks,
      (google_cost_micros::numeric/1000000)/nullif(google_leads,0) as cost_per_google_lead,
      currency
    from private.dpa_marketing_daily_snapshots
    where (select private.is_manager())
    order by report_day desc limit greatest(1,least(coalesce(p_days,30),30))
  ) s
$$;

revoke all on function private.dpa_capture_trend_days(integer) from public,anon,authenticated;
revoke all on function public.manager_marketing_trend(integer) from public,anon,authenticated;
grant execute on function public.manager_marketing_trend(integer) to authenticated;

-- Seed completed days once. The hourly check picks up the latest completed
-- day and newly received Google Ads rows without recording partial days.
select private.dpa_capture_trend_days(30);
select cron.schedule('dpa-marketing-daily-history','19 * * * *','select private.dpa_capture_trend_days(30)');
