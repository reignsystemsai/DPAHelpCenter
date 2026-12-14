create or replace function private.prephub_save_eod(p_day date)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  since timestamptz := p_day::timestamp at time zone 'America/New_York';
  until_at timestamptz := (p_day+1)::timestamp at time zone 'America/New_York';
  tracks jsonb;
  stuck jsonb;
  activity jsonb;
  audit jsonb;
  marketing jsonb;
  report jsonb;
  expected_calls integer;
  actual_calls integer;
  notice_url constant text := 'https://www.dpahelpcenter.com/manager/#prephub-eod';
  dpa_levels text;
  prep_levels text;
begin
  if not pg_try_advisory_xact_lock(59212041) or until_at>now() then return false; end if;
  if exists(select 1 from private.prephub_eod_reports where report_day=p_day) then return false; end if;

  with leads as (
    select l.id, case when l.current_readiness_score=100 then 'dpa' else 'prephub' end as track,
      coalesce(e.level,0) as level
    from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    left join private.manager_engagement_ladder e on e.lead_id=l.id
    where l.created_at<until_at and not private.prephub_report_cohort(l.id)
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  ), breakdown as (
    select track, level, count(*) as total from leads group by track,level
  ), grid as (
    select track, level, coalesce(b.total,0) as total from (values ('prephub'),('dpa')) t(track)
      cross join generate_series(0,8) l(level) left join breakdown b using(track,level)
  )
  select jsonb_object_agg(track,buckets) into tracks from (
    select track,jsonb_object_agg(level,total) as buckets from grid group by track
  ) grouped;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lead_id', s.lead_id,'name',concat_ws(' ',l.first_name,l.last_name),'track',s.track,
    'step',s.step,'reason',s.reason,'stuck_since',s.stuck_since,'dot_action',v.action,
    'delivery',o.status
  ) order by s.stuck_since,s.step),'[]') into stuck
  from private.nancy_stuck_steps s join public.prephub_leads l on l.id=s.lead_id
  left join public.lead_operations op on op.lead_id=s.lead_id
  left join public.prephub_audit_outbox o on o.event_key=s.push_key and o.channel='email'
  left join lateral (
    select action from private.dot_nancy_reviews r
    where (r.lead_id,r.step,r.due_at)=(s.lead_id,s.step,s.due_at) and r.action_at<until_at
    order by r.action_at desc limit 1
  ) v on true
  where s.status='stuck' and s.stuck_since<until_at
    and op.archived_at is null and op.deleted_at is null and op.purging_at is null
    and not private.prephub_report_cohort(l.id);

  select jsonb_build_object(
    'nancy', coalesce((select jsonb_agg(jsonb_build_object('lead_id',s.lead_id,'step',s.step,'status',o.status)
       order by o.created_at)
      from private.nancy_stuck_steps s join public.prephub_audit_outbox o on o.event_key=s.push_key and o.channel='email'
      where s.push_key like 'nancy:%' and s.pushed_at>=since and s.pushed_at<until_at),'[]'),
    'dot', coalesce((select jsonb_agg(jsonb_build_object('lead_id',r.lead_id,'step',r.step,'action',r.action,'detail',r.detail)
      order by r.action_at)
      from private.dot_nancy_reviews r where r.action_at>=since and r.action_at<until_at),'[]')
  ) into activity;

  select jsonb_build_object('status',state,'call_count',call_count,'scores',result->'calls','top_script_fixes',result->'top_script_fixes')
  into audit from private.dot_daisy_audits where report_day=p_day;
  if audit is null then
    audit:=jsonb_build_object('status',case when exists(
      select 1 from private.dot_daisy_audit_settings where singleton and enabled
    ) then 'not recorded' else 'paused' end);
  end if;

  with current_campaign as (
    select campaign_id,currency,synced_at from public.dpa_google_ads_daily
    order by synced_at desc,report_date desc limit 1
  )
  select jsonb_build_object('currency',c.currency,'synced_at',c.synced_at,
    'spend', a.cost_micros::numeric/1000000,'clicks',a.clicks,
    'google_leads', (
      select count(*) from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
      where l.created_at>=since and l.created_at<until_at and private.prephub_lead_source(l.assessment)='Google'
        and o.deleted_at is null and o.purging_at is null and not private.prephub_report_cohort(l.id)
    ))
  into marketing from (values (1)) anchor(n) left join current_campaign c on true
  left join public.dpa_google_ads_daily a on a.campaign_id=c.campaign_id and a.report_date=p_day;

  select count(distinct j.lead_id) into expected_calls
  from public.prephub_autopilot_jobs j
  join public.prephub_autopilot_snapshot l on l.id=j.lead_id
  join public.prephub_autopilot_settings p on p.id and p.calls_released and not p.paused
    and (p.pilot_lead_id is null or p.pilot_lead_id=l.id)
  where j.channel='call' and j.due_at>=since and j.due_at<until_at-interval '2 hours'
    and j.status in ('pending','working','submitted','needs_review')
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and public.prephub_audit_can_call(l.id,private.prephub_e164(l.phone))
    and not private.prephub_report_cohort(l.id);
  select count(*) into actual_calls from (
    select a.provider_id as sid from public.daisy_crm_actions a
    where a.kind='call' and a.provider_id is not null and a.executed_at>=since and a.executed_at<until_at
      and not private.prephub_report_cohort(a.lead_id)
    union
    select coalesce(nullif(c.metadata->>'twilio_call_sid',''),nullif(c.metadata->>'call_id','')) as sid
    from public.helux_cases c where c.direction='outbound' and lower(c.ai_agent)='daisy'
      and c.last_call_at>=since and c.last_call_at<until_at
      and not private.prephub_report_cohort(c.lead_id)
    union
    select c.provider_message_id as sid from public.lead_communications c
    where c.direction='outbound' and c.channel='call' and c.provider_message_id like 'CA%'
      and c.occurred_at>=since and c.occurred_at<until_at
      and not private.prephub_report_cohort(c.lead_id)
  ) placed where sid is not null;

  report:=jsonb_build_object(
    'day',p_day,'tracks',tracks,'stuck',stuck,'activity',activity,'daisy',audit,
    'google',marketing,'calls',jsonb_build_object('placed',actual_calls,'eligible_overdue',expected_calls)
  );
  insert into private.prephub_eod_reports(report_day,report) values(p_day,report) on conflict do nothing;
  if not found then return false; end if;

  select string_agg(tracks->'dpa'->>level::text,', ' order by level),
    string_agg(tracks->'prephub'->>level::text,', ' order by level)
  into dpa_levels,prep_levels from generate_series(1,8) level;
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
  values
    ('prephub-eod:'||p_day,'daily_status','PrepHub End-of-Day',
      left(format('%s ET · %s stuck steps · Nancy queued %s · Dot took %s actions · %s Daisy calls · Google %s / %s leads.',
        p_day,jsonb_array_length(stuck),jsonb_array_length(activity->'nancy'),jsonb_array_length(activity->'dot'),actual_calls,
        coalesce((marketing->>'currency')||' '||(marketing->>'spend')||' spend','spend unavailable'),marketing->>'google_leads'),240),
      'Open the full report: '||notice_url,'logged'),
    ('prephub-eod:'||p_day||':levels','daily_status','PrepHub End-of-Day',
      left(format('Highest levels 1–8 · DPA: %s · PrepHub: %s. No milestone yet: DPA %s, PrepHub %s.',
        dpa_levels,prep_levels,tracks#>>'{dpa,0}',tracks#>>'{prephub,0}'),240),
      'See the stuck leads, reasons, and nurture delivery details: '||notice_url,'logged'),
    ('prephub-eod:'||p_day||':daisy','daily_status','PrepHub End-of-Day',
      left(format('Daisy transcript audit: %s. %s',
        audit->>'status',coalesce(audit#>>'{top_script_fixes,0}','')),240),
      'See all available call scores and script fixes: '||notice_url,'logged')
  on conflict(event_key) do nothing;

  if expected_calls>=3 and actual_calls=0 then
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
    values ('prephub-eod:'||p_day||':call-outage','failed','PrepHub End-of-Day',
      'No live Daisy call was recorded while three or more consented calls were overdue.',
      'Check the Daisy dispatch service and provider receipts in Manager.','logged')
    on conflict(event_key) do nothing;
    if private.owner_sms_allowed() then
      begin
        perform public.owner_sms_lifestyle_add('lifestyle-prephub-call-outage-'||p_day,
          'DPA Help Center: No calls were recorded while multiple eligible Daisy calls were overdue. Check Lifestyle 6 Business Updates.',
          now()+interval '1 day', array[now()]);
      exception when others then raise warning 'Owner call outage SMS could not be queued: %', sqlstate;
      end;
    end if;
  end if;
  -- The existing Dot monitor owns Google Ads sync incident texts, preventing duplicate alerts.
  return true;
end;
$$;

create or replace function public.manager_prephub_eod(p_day date default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select report from private.prephub_eod_reports
  where exists(
    select 1 from public.manager_members m where m.user_id=auth.uid() and m.active and m.role='owner'
  ) and (p_day is null or report_day=p_day)
  order by report_day desc limit 1
$$;
