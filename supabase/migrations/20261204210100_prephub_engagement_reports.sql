create table public.prephub_meta_insights (
  bucket_at timestamptz not null,
  interval_kind text not null check(interval_kind in ('hour','day')),
  campaign_id text not null,
  campaign_name text not null,
  ad_id text not null,
  ad_name text not null,
  currency text not null,
  spend numeric not null check(spend>=0),
  impressions bigint not null check(impressions>=0),
  clicks bigint not null check(clicks>=0),
  reach bigint,
  provider_leads integer,
  synced_at timestamptz not null default now(),
  primary key(bucket_at,interval_kind,campaign_id,ad_id)
);
alter table public.prephub_meta_insights enable row level security;
revoke all on public.prephub_meta_insights from public,anon,authenticated;
grant select,insert,update on public.prephub_meta_insights to service_role;

create table public.prephub_engagement_reports (
  bucket_at timestamptz primary key,
  metrics jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.prephub_engagement_reports enable row level security;
revoke all on public.prephub_engagement_reports from public,anon,authenticated;
grant select on public.prephub_engagement_reports to authenticated;
grant select,insert,update on public.prephub_engagement_reports to service_role;
create policy prephub_engagement_report_read on public.prephub_engagement_reports for select to authenticated using (private.is_manager());

create table public.prephub_engagement_proposals (
  key text primary key,
  category text not null,
  problem text not null,
  evidence jsonb not null,
  priority integer not null check(priority between 1 and 100),
  status text not null default 'review' check(status in ('review','approved','skipped','applied','verified')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.prephub_engagement_proposals enable row level security;
revoke all on public.prephub_engagement_proposals from public,anon,authenticated;
grant select on public.prephub_engagement_proposals to authenticated;
grant select,insert,update on public.prephub_engagement_proposals to service_role;
create policy prephub_engagement_proposal_read on public.prephub_engagement_proposals for select to authenticated using (private.is_manager());

create function public.prephub_engagement_report(p_start timestamptz,p_end timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare report jsonb;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' and not private.is_manager()
    and session_user not in ('postgres','supabase_admin') then
    raise exception 'Manager permission required';
  end if;
  if p_end<=p_start or p_end-p_start>interval '8 days' then raise exception 'Select an hour, day or week'; end if;

  with scope as (
    select l.id,l.created_at,l.claimed_at,l.current_readiness_score,l.assessment,
      coalesce(nullif(l.assessment->>'utm_campaign',''),nullif(l.assessment->>'campaign',''),
        nullif(l.assessment->>'source',''),'Unattributed') as campaign,
      coalesce(nullif(l.assessment->>'utm_content',''),'Unattributed') as ad
    from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    where o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
      and l.lead_id !~* '(^test|[-_]test[-_])' and lower(l.first_name) not in ('test','qa')
      and private.prephub_e164(l.phone) is distinct from '+16892828783'
      and private.prephub_e164(l.phone) is distinct from '+13055189384'
      and lower(l.email) not in ('info@dpahelpcenter.com','drtglobal@gmail.com')
  ), audits as (
    select lead_id,section,stall from public.prephub_audit_leads
    where audited_at=(select max(audited_at) from public.prephub_audit_leads)
  ), leads as (
    select s.*,
      exists(select from public.prephub_page_presence v where v.lead_id=s.id and v.seen_at>=s.created_at and v.seen_at<p_end)
       or exists(select from public.webinar_watch_sessions v where v.lead_id=s.id and v.started_at<p_end and v.watched_seconds>0)
       or exists(select from public.lead_communications c where c.lead_id=s.id and c.direction='inbound' and c.occurred_at<p_end) as engaged,
      contact.first_at
    from scope s left join lateral (
      select min(event_at) as first_at from (
        select c.occurred_at as event_at from public.lead_communications c
        where c.lead_id=s.id and c.direction='outbound' and c.channel in ('email','sms','call')
          and c.provider_message_id is not null and c.occurred_at>=s.created_at and c.occurred_at<p_end
        union all
        select a.executed_at from public.daisy_crm_actions a where a.lead_id=s.id and a.kind='call'
          and a.provider_id is not null and a.executed_at>=s.created_at and a.executed_at<p_end
      ) first_touch
    ) contact on true
    where s.created_at>=p_start and s.created_at<p_end
  ), lead_counts as (
    select campaign,ad,count(*) as leads,count(*) filter(where engaged) as engaged,
      count(*) filter(where first_at<=created_at+interval '5 minutes') as contacted_within_five,
      count(*) filter(where first_at is null and created_at<=p_end-interval '5 minutes') as no_contact_after_five,
      count(*) filter(where exists(select from public.prephub_funnel_milestones m where m.lead_id=leads.id and m.stage='100' and m.reached_at<p_end)) as ready,
      count(*) filter(where exists(select from public.prephub_applications a where a.lead_id=leads.id and a.submitted_at<p_end)) as applications
    from leads group by campaign,ad
  ), comms as (
    select c.channel,c.template_key,c.status,c.metadata,c.direction,c.provider_message_id
    from public.lead_communications c join scope s on s.id=c.lead_id
    where c.occurred_at>=p_start and c.occurred_at<p_end and coalesce(c.metadata->>'test','false')<>'true'
      and c.template_key not like '%owner_forward%'
  ), message_qc as (
    select channel,template_key,
      count(*) filter(where direction='outbound' and provider_message_id is not null) as sent,
      count(*) filter(where direction='outbound' and status in ('delivered','opened','clicked')) as delivered,
      count(*) filter(where direction='outbound' and (status='opened' or metadata->>'resend_open_seen'='true')) as opened,
      count(*) filter(where direction='outbound' and status='clicked') as clicked,
      count(*) filter(where direction='inbound' and coalesce(metadata->>'keyword','MESSAGE')='MESSAGE') as replies,
      count(*) filter(where direction='inbound' and metadata->>'keyword'='STOP') as unsubscribe,
      count(*) filter(where direction='outbound' and status='failed') as failures
    from comms where channel in ('email','sms') group by channel,template_key
  ), calls as (
    select a.result,a.provider_id from public.daisy_crm_actions a join scope s on s.id=a.lead_id
    where a.kind='call' and a.executed_at>=p_start and a.executed_at<p_end
  ), watch as (
    select s.webinar_id,s.watched_seconds,coalesce(w.duration_seconds,w.duration_minutes*60) as duration,s.recorded_clicks
    from public.webinar_watch_sessions s join public.webinars w on w.id=s.webinar_id
    where s.started_at>=p_start and s.started_at<p_end
  ), watch_qc as (
    select count(*) as plays,count(*) filter(where watched_seconds>=duration*.75) watched_most,
      round(avg(least(100,watched_seconds*100.0/nullif(duration,0)))) avg_percent,
      percentile_disc(.5) within group(order by watched_seconds) filter(where watched_seconds>0 and watched_seconds<duration) as median_incomplete_second,
      count(*) filter(where recorded_clicks<>'{}'::jsonb) as recorded_cta_clicks
    from watch where watched_seconds>0
  ), ad_stats as (
    select campaign_id,ad_id,max(campaign_name) campaign_name,max(ad_name) ad_name,max(currency) currency,
      sum(spend) spend,sum(impressions) impressions,sum(clicks) clicks,
      case when count(*)=1 and count(reach)=1 then max(reach) end reach,sum(provider_leads) provider_leads
    from public.prephub_meta_insights where bucket_at>=p_start and bucket_at<p_end
      and interval_kind=case when p_end-p_start<=interval '1 hour' then 'hour' else 'day' end
    group by campaign_id,ad_id
  ), campaign_report as (
    select coalesce(l.campaign,m.campaign_id) campaign,coalesce(l.ad,m.ad_id) ad,m.campaign_name,m.ad_name,m.currency,
      m.spend,m.impressions,m.clicks,m.reach,m.provider_leads,
      coalesce(l.leads,0) leads,coalesce(l.engaged,0) engaged,coalesce(l.ready,0) ready,coalesce(l.applications,0) applications,
      round(m.clicks*100.0/nullif(m.impressions,0),2) ctr,
      round(m.spend/nullif(m.clicks,0),2) cpc,
      round(m.spend/nullif(l.leads,0),2) cpl,
      round(m.spend/nullif(l.engaged,0),2) cost_engaged,
      round(m.spend/nullif(l.ready,0),2) cost_ready,
      round(m.spend/nullif(l.applications,0),2) cost_application
    from lead_counts l full join ad_stats m on m.campaign_id=l.campaign and m.ad_id=l.ad
  )
  select jsonb_build_object('start',p_start,'end',p_end,
    'leads',(select count(*) from leads),'engaged',(select count(*) from leads where engaged),
    'contacted_within_five',(select count(*) from leads where first_at<=created_at+interval '5 minutes'),
    'no_contact_after_five',(select count(*) from leads where first_at is null and created_at<=p_end-interval '5 minutes'),
    'ready',(select count(*) from public.prephub_funnel_milestones m join scope s on m.lead_id=s.id where stage='100' and reached_at>=p_start and reached_at<p_end),
    'applications',(select count(*) from public.prephub_applications a join scope s on a.lead_id=s.id where submitted_at>=p_start and submitted_at<p_end),
    'messages',(select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from message_qc q),
    'calls',(select jsonb_build_object('placed',count(*) filter(where provider_id is not null),
      'answered',count(*) filter(where result->>'outcome' in ('interested','callback','completed','stop') or result->>'answered_by'='human'),
      'voicemail',count(*) filter(where result->>'outcome'='voicemail'),
      'transfers',count(*) filter(where result->>'transfer_result' is not null or result#>>'{transfer,result}' is not null),
      'mean_seconds',round(avg(case when result->>'duration_seconds'~'^[0-9]{1,6}$' then (result->>'duration_seconds')::int end)),
      'with_transcript',count(*) filter(where jsonb_typeof(result->'transcript')='array')) from calls),
    'webinar',(select to_jsonb(watch_qc) from watch_qc),
    'prep_logins',(select count(distinct lead_id) from public.prephub_page_presence where seen_at>=p_start and seen_at<p_end),
    'prep_stalls',(select coalesce(jsonb_agg(to_jsonb(grouped)),'[]'::jsonb) from (select section,stall,count(*) as leads from audits group by section,stall) grouped),
    'manychat',(select jsonb_build_object('requests',count(*),'lead_requests',count(*) filter(where lead_id is not null),
      'errors',count(*) filter(where http_status>=400),'inbox_feed_available',false)
      from private.manychat_requests where not is_test and received_at>=p_start and received_at<p_end),
    'meta_connected',exists(select from public.prephub_meta_insights),
    'ad_rows',(select coalesce(jsonb_agg(to_jsonb(campaign_report) order by campaign,ad),'[]'::jsonb) from campaign_report))
  into report;
  return report;
end;
$$;

revoke all on function public.prephub_engagement_report(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.prephub_engagement_report(timestamptz,timestamptz) to authenticated,service_role;
