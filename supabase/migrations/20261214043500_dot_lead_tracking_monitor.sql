create function private.dot_lead_tracking_is_real(l public.prephub_leads)
returns boolean language sql stable set search_path = '' as $$
  select not private.prephub_report_cohort(l.id)
    and coalesce(l.assessment->>'is_test', 'false') <> 'true'
    and coalesce(l.assessment->>'owner_test', 'false') <> 'true'
    and coalesce(l.assessment#>>'{manychat,is_test}', 'false') <> 'true'
    and lower(coalesce(l.assessment->>'gclid', '')) <> 'test123'
    and coalesce(l.lead_id, '') not like 'DPA-ATTRIBUTION-%'
    and coalesce(l.lead_id, '') not like 'DPA-COHORT-%'
    and not exists (
      select 1 from public.lead_operations o
      where o.lead_id = l.id and (o.archived_at is not null or o.deleted_at is not null)
    )
$$;

-- Read the same reporting window, filters, and aggregates as Manager Marketing.
create function private.dot_lead_tracking_marketing_snapshot()
returns jsonb
language sql stable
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
$$;

create table private.dot_lead_tracking_state (
  singleton boolean primary key default true check (singleton),
  activated_at timestamptz not null default statement_timestamp(),
  checked_at timestamptz,
  sync_incident text,
  missing_incident text,
  zero_lead_streak boolean not null default false
);
insert into private.dot_lead_tracking_state default values;

create table private.dot_lead_tracking_missing (
  lead_id uuid primary key,
  flagged_at timestamptz not null,
  resolved_at timestamptz
);

create function private.dot_lead_tracking_has_source(a jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select exists (
    select 1
    from jsonb_each_text(case when jsonb_typeof(a)='object' then a else '{}'::jsonb end) f
    where f.key in ('utm_source','utm_medium','utm_campaign','utm_term','utm_content','gclid','fbclid','referrer')
      and nullif(btrim(f.value), '') is not null
  ) or coalesce(
    (nullif(btrim(a->>'source'), '') is not null and a->>'source' <> 'DPA Help Center Desktop Funnel')
    or (a->>'submit_type' = 'repeat_buyer_capture' and nullif(btrim(a->>'landing_path'), '') is not null),
    false
  )
$$;

create function private.dot_lead_tracking_note(p_key text, p_kind text, p_summary text, p_step text, p_at timestamptz)
returns void language sql set search_path = '' as $$
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status,created_at)
  values ('dot-lead-tracking:'||p_key,p_kind,'Dot Lead Tracking',left(p_summary,240),p_step,'logged',p_at)
  on conflict (event_key) do nothing
$$;

create function private.dot_lead_tracking_text(p_incident text, p_body text)
returns void language plpgsql set search_path = '' as $$
begin
  if private.owner_sms_allowed() then
    perform public.owner_sms_lifestyle_add(
      'lifestyle-dot-'||p_incident, p_body, now()+interval '2 days', array[now()]
    );
  end if;
exception when others then
  -- A disabled or unavailable SMS lane must leave the Business Update intact.
  raise warning 'Dot lead tracking owner SMS unavailable: %', sqlstate;
end;
$$;

create function private.dot_lead_tracking_run(p_at timestamptz default statement_timestamp())
returns void language plpgsql set search_path = '' as $$
declare
  state private.dot_lead_tracking_state%rowtype;
  latest public.dpa_google_ads_daily%rowtype;
  today date;
  summary_sunday date;
  eligible_sunday boolean;
  report jsonb;
  synced timestamptz;
  local_zone text;
  new_missing uuid;
  has_missing boolean;
  spend_streak boolean;
  google_leads bigint;
  instagram_leads bigint;
  direct_leads bigint;
  spend numeric;
  cost_per_lead numeric;
  report_days bigint;
  first_google timestamptz;
begin
  if not pg_try_advisory_xact_lock(744140435) then return; end if;
  select * into strict state from private.dot_lead_tracking_state where singleton;
  select * into latest from public.dpa_google_ads_daily order by synced_at desc, report_date desc limit 1;
  synced := latest.synced_at;
  local_zone := coalesce(latest.time_zone, 'America/New_York');
  today := (p_at at time zone local_zone)::date;

  -- The overlap covers leads committed after a scan selected its candidates.
  for new_missing in
    insert into private.dot_lead_tracking_missing(lead_id,flagged_at)
    select l.id,p_at from public.prephub_leads l
    where l.created_at >= greatest(state.activated_at,coalesce(state.checked_at,state.activated_at)-interval '1 hour')
      and l.created_at <= p_at and private.dot_lead_tracking_is_real(l)
      and not private.dot_lead_tracking_has_source(l.assessment)
    on conflict (lead_id) do nothing returning lead_id
  loop
    perform private.dot_lead_tracking_note('missing-lead:'||new_missing, 'failed',
      'A PrepHub lead saved with no source attribution (record '||new_missing||').',
      'Check source capture on the saved lead in Manager.',p_at);
  end loop;

  update private.dot_lead_tracking_missing m set resolved_at=p_at
  where m.resolved_at is null and not exists (
    select 1 from public.prephub_leads l where l.id=m.lead_id
      and private.dot_lead_tracking_is_real(l) and not private.dot_lead_tracking_has_source(l.assessment)
  );
  select exists(select from private.dot_lead_tracking_missing where resolved_at is null) into has_missing;
  if has_missing and state.missing_incident is null then
    state.missing_incident := 'source-'||extract(epoch from p_at)::bigint;
    perform private.dot_lead_tracking_text(state.missing_incident,
      'Dot alert: PrepHub saved a lead without source attribution. Check Business Updates in Lifestyle 6.');
  elsif not has_missing and state.missing_incident is not null then
    state.missing_incident := null;
  end if;

  if coalesce(synced,state.activated_at) < p_at-interval '2 hours' then
    if state.sync_incident is null then
      state.sync_incident := 'sync-'||extract(epoch from p_at)::bigint;
      perform private.dot_lead_tracking_note(state.sync_incident, 'failed',
        'Google Ads sync is more than 2 hours overdue.',
        'Check the hourly Google Ads Script run and the report endpoint.',p_at);
      perform private.dot_lead_tracking_text(state.sync_incident,
        'Dot alert: Google Ads has not synced to Manager in more than 2 hours. Check Lifestyle 6 Business Updates.');
    end if;
  elsif state.sync_incident is not null then
    state.sync_incident := null;
  end if;

  -- Verify the lead against the same snapshot that supplies the Manager cards.
  if synced is not null and not exists (
    select from public.doug_business_alerts where event_key='dot-lead-tracking:first-google'
  ) then
    report := private.dot_lead_tracking_marketing_snapshot();
    select min(l.created_at) into first_google from public.prephub_leads l
    where l.created_at >= greatest(
        '2026-12-14 01:27:29+00'::timestamptz, ((report->>'from')::date::timestamp at time zone local_zone)
      )
      and l.created_at < (((report->>'through')::date+1)::timestamp at time zone local_zone)
      and (not (report->>'includes_partial_day')::boolean or l.created_at<=synced)
      and private.prephub_lead_source(l.assessment)='Google' and private.dot_lead_tracking_is_real(l);
    google_leads := coalesce((report->>'google')::bigint,0);
    cost_per_lead := (report->>'cost_per_google_lead')::numeric;
    if first_google is not null and google_leads>0 and cost_per_lead=(report->>'spend')::numeric/nullif(google_leads,0) then
      perform private.dot_lead_tracking_note('first-google','completed',
        format('First Google lead tracked. PrepHub shows Google. Manager shows %s Google lead(s) and %s %s per Google lead.',
          google_leads,round(cost_per_lead,2),latest.currency),
        'Claude: confirm Google Ads recorded the site lead conversion in the Google Ads account.',p_at);
    end if;
  end if;

  -- A missing Ads row fails the streak check rather than counting as a zero day.
  select count(*)=3 and count(*) filter(where d.cost_micros>0)=3
    and not exists (
      select 1 from public.prephub_leads l
      where l.created_at >= ((today-3)::timestamp at time zone local_zone)
        and l.created_at < (today::timestamp at time zone local_zone)
        and private.prephub_lead_source(l.assessment)='Google'
        and private.dot_lead_tracking_is_real(l)
    ) into spend_streak
  from public.dpa_google_ads_daily d
  where d.campaign_id=latest.campaign_id and d.report_date between today-3 and today-1;

  if spend_streak and not state.zero_lead_streak then
    perform private.dot_lead_tracking_note('zero-google:'||today,'failed',
      'Google Ads spent money on 3 consecutive completed days with zero Google-source leads.',
      'Review the campaign and website source attribution in Manager Marketing.',p_at);
  end if;

  -- Sunday's post covers the seven completed local dates ending Saturday.
  summary_sunday := today-extract(dow from today)::integer;
  eligible_sunday := (p_at at time zone local_zone) >= summary_sunday::timestamp+interval '9 hours'
    and summary_sunday >= (state.activated_at at time zone local_zone)::date;
  if eligible_sunday and not exists (
    select from public.doug_business_alerts where event_key='dot-lead-tracking:weekly:'||summary_sunday
  ) then
    select count(*),sum(d.cost_micros)::numeric/1000000 into report_days,spend
    from public.dpa_google_ads_daily d
    where d.campaign_id=latest.campaign_id and d.report_date between summary_sunday-7 and summary_sunday-1;
    select count(*) filter(where source='Google'),count(*) filter(where source='Instagram'),
      count(*) filter(where source='Direct/Other') into google_leads,instagram_leads,direct_leads
    from (
      select private.prephub_lead_source(l.assessment) as source from public.prephub_leads l
      where l.created_at >= ((summary_sunday-7)::timestamp at time zone local_zone)
        and l.created_at < (summary_sunday::timestamp at time zone local_zone)
        and private.dot_lead_tracking_is_real(l)
    ) leads;
    perform private.dot_lead_tracking_note('weekly:'||summary_sunday,'completed',
      format('%s to %s. Google spend %s; Google leads %s; cost per Google lead %s; Instagram leads %s; Direct/Other leads %s.',
        summary_sunday-7,summary_sunday-1,
        case when report_days=7 then round(spend,2)||' '||latest.currency
          else 'incomplete ('||report_days||'/7 days synced)' end,
        google_leads,case when report_days=7 and google_leads>0
          then round(spend/nullif(google_leads,0),2)||' '||latest.currency else 'unavailable' end,
        instagram_leads,direct_leads),
      'See Manager Marketing for the latest synced totals.',p_at);
  end if;

  update private.dot_lead_tracking_state set checked_at=p_at,sync_incident=state.sync_incident,
    missing_incident=state.missing_incident,zero_lead_streak=spend_streak
  where singleton;
end;
$$;

alter table private.dot_lead_tracking_state enable row level security;
alter table private.dot_lead_tracking_missing enable row level security;
revoke all on private.dot_lead_tracking_state, private.dot_lead_tracking_missing from public, anon, authenticated;
revoke all on function private.dot_lead_tracking_has_source(jsonb),
  private.dot_lead_tracking_is_real(public.prephub_leads),
  private.dot_lead_tracking_marketing_snapshot(),
  private.dot_lead_tracking_note(text,text,text,text,timestamptz),
  private.dot_lead_tracking_text(text,text), private.dot_lead_tracking_run(timestamptz)
  from public, anon, authenticated;

select cron.schedule('dot-lead-tracking-monitor','3,13,23,33,43,53 * * * *',
  'select private.dot_lead_tracking_run()');
