CREATE OR REPLACE FUNCTION public.prephub_funnel_rows_before_manychat(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_track text DEFAULT NULL::text, p_state text DEFAULT NULL::text, p_source text DEFAULT NULL::text, p_offset integer DEFAULT 0)
 RETURNS TABLE(lead_id uuid, name text, source text, state text, primary_track text, milestones jsonb, historical_score integer, application_started boolean, preapproved boolean, under_contract boolean, closed boolean, last_progress timestamp with time zone, channels jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with cohort as (
   select l.*,a.legacy_at,a.last_prephub_activity_at,o.app_started,o.preapproval_received,o.pipeline_stage,
     coalesce(nullif(l.assessment->>'utm_campaign',''),nullif(l.assessment->>'campaign',''),
       nullif(l.assessment->>'utm_source',''),nullif(l.assessment->>'source',''),'Unknown') attribution
   from public.prephub_leads l
   left join public.prephub_autopilot_leads a on a.lead_id=l.id
   left join public.lead_operations o on o.lead_id=l.id
   where (select private.is_manager()) and not private.prephub_report_cohort(l.id) and o.archived_at is null and o.deleted_at is null
     and (p_from is null or l.created_at >= (p_from::timestamp at time zone 'America/New_York'))
     and (p_to is null or l.created_at < ((p_to+1)::timestamp at time zone 'America/New_York'))
     and (p_track is null or p_track=l.nurture_track or p_track='welcome-back' and a.legacy_at is not null)
     and (p_state is null or p_state=coalesce(l.nurture_state,'unknown'))
     and (p_source is null or position(lower(p_source) in lower(coalesce(l.assessment->>'utm_campaign','')||' '||
       coalesce(l.assessment->>'campaign','')||' '||coalesce(l.assessment->>'utm_source','')||' '||
       coalesce(l.assessment->>'source','')||' '||coalesce(l.assessment->>'landing_page','')))>0
       or lower(p_source)='unknown' and not (coalesce(l.assessment,'{}'::jsonb) ?| array['utm_campaign','campaign','utm_source','source','landing_page']))
   order by l.created_at desc,l.id
   limit 501 offset greatest(p_offset,0)
 )
 select l.id,concat_ws(' ',l.first_name,l.last_name),l.attribution,coalesce(l.nurture_state,'unknown'),
   l.nurture_track,coalesce(m.history,'{}'::jsonb)||jsonb_strip_nulls(jsonb_build_object(
     'new',l.created_at,'contacted',least(mail.first_delivered,call.first_answered),
     'watched',least(video.first_watched,webinar.first_watched),'login',l.claimed_at,'100',coalesce(l.dpa_entered_at,(m.history->>'100')::timestamptz),
     'application',app.first_saved
   )),
   greatest(coalesce(l.initial_readiness_score,0),coalesce(l.current_readiness_score,0)),
   coalesce(l.app_started,false),coalesce(l.preapproval_received,false),
   coalesce(l.pipeline_stage in ('Under Contract','Clear to Close','Closed Date'),false),
   coalesce(l.pipeline_stage='Closed Date',false),
   greatest(l.created_at,l.claimed_at,l.last_prephub_activity_at,app.first_saved,m.latest,video.latest,webinar.first_watched),
   jsonb_build_object(
     'email_delivered',mail.delivered,'email_opened',mail.opened,'email_clicked',mail.clicked,
     'video_watched',video.watched+webinar.on_demand,
     'calls_placed',call.placed+mail.helux_calls,'calls_answered',call.answered+mail.helux_answered,
     'calls_voicemail',call.voicemail+mail.helux_voicemail,'transfers_answered',call.bridged+mail.helux_bridged,
     'transfers_missed',call.missed+mail.helux_missed,'opt_out',coalesce(pref.stopped,false) or call.stopped,
     'texts_sent',mail.texts,'live_invites',mail.invites,'webinar_registered',webinar.registrations,
     'webinar_attended',webinar.attended,'webinar_replays',webinar.replays,
     'comment_start','START'=any(ig.keywords),'comment_prephub','PREPHUB'=any(ig.keywords),'comment_started','STARTED'=any(ig.keywords)
   )
 from cohort l
 left join lateral (
   select jsonb_object_agg(stage,reached_at) as history,max(reached_at) latest
   from public.prephub_funnel_milestones where lead_id=l.id
 ) m on true
 left join lateral (
   select min(occurred_at) filter(where channel='email' and direction='outbound' and status in ('delivered','opened','clicked')) first_delivered,
     count(*) filter(where channel='email' and direction='outbound' and status in ('delivered','opened','clicked')) delivered,
     count(*) filter(where channel='email' and direction='outbound' and (status='opened' or metadata->>'resend_open_seen'='true')) opened,
     count(*) filter(where channel='email' and direction='outbound' and status='clicked') clicked,
     count(*) filter(where channel in ('sms','text') and direction='outbound' and status in ('sent','delivered')) texts,
     count(*) filter(where template_key like 'prephub_autopilot_webinar-live-%' and direction='outbound'
       and status in ('sent','delivered','opened','clicked')) invites,
     count(*) filter(where channel='call' and provider='helux' and direction='outbound') helux_calls,
     count(*) filter(where channel='call' and provider='helux' and direction='outbound' and status='answered') helux_answered,
     count(*) filter(where channel='call' and provider='helux' and direction='outbound' and status='voicemail') helux_voicemail,
     count(*) filter(where channel='call' and provider='helux' and metadata->>'doug_transfer_status' in ('bridged','answered')) helux_bridged,
     count(*) filter(where channel='call' and provider='helux' and metadata->>'doug_transfer_status' in ('no-answer','busy','failed','voicemail')) helux_missed
   from public.lead_communications c where c.lead_id=l.id
 ) mail on true
 left join lateral (
   select count(*) placed,count(*) filter(where answered) answered,
     min(at) filter(where answered) first_answered,
     count(*) filter(where outcome='voicemail') voicemail,
     count(*) filter(where handoff in ('bridged','answered')) bridged,
     count(*) filter(where handoff in ('no-answer','no_answer','busy','failed','voicemail')) missed,
     coalesce(bool_or(outcome in ('stop','opted_out','do_not_call','wrong_number','not_interested')),false) stopped
   from (
     select coalesce(d.executed_at,d.created_at) at,d.result->>'outcome' outcome,
       coalesce(d.result->>'doug_transfer_status',d.result->>'transfer_result') handoff,
       case when jsonb_typeof(d.result->'transcript')='array' then exists(
         select 1 from jsonb_array_elements(d.result->'transcript') turn where turn->>'role'='client'
       ) else d.result->>'outcome' in ('answered','transferred') end answered
     from public.daisy_crm_actions d where d.kind='call' and d.lead_id=l.id and d.provider_id is not null
   ) outcomes
 ) call on true
 left join lateral (
   select min(coalesce(v.half_at,v.completed_at)) first_watched,
     max(greatest(v.half_at,v.completed_at)) latest,count(*) watched
   from public.prephub_autopilot_video_links v where v.lead_id=l.id and coalesce(v.half_at,v.completed_at) is not null
 ) video on true
 left join lateral (
   select count(*) on_demand,count(*) filter(where w.kind='on_demand' and exists (select 1 from public.webinar_live_rooms room where room.webinar_id=w.webinar_id)) replays,min(w.started_at) first_watched,
     (select count(*) from public.webinar_registrations r where r.lead_id=l.id or (r.lead_id is null and lower(r.email)=lower(nullif(l.email,'')))) registrations,
     (select count(*) from public.webinar_registrations r where (r.lead_id=l.id or (r.lead_id is null and lower(r.email)=lower(nullif(l.email,'')))) and r.attended_at is not null) attended
   from public.webinar_watch_sessions w where w.lead_id=l.id and w.watched_seconds>0
 ) webinar on true
 left join lateral (
   select min(occurred_at) first_saved from public.prephub_application_audit
   where lead_id=l.id and event in ('created','submitted')
 ) app on true
 left join lateral (
   select (a.stop_reason is not null) stopped from public.prephub_autopilot_leads a where a.lead_id=l.id
 ) pref on true
 left join lateral (
   select array(
     select c.keyword from public.prephub_instagram_comments c where c.lead_id=l.id
     union select upper(coalesce(l.assessment->>'instagram_keyword',l.assessment#>>'{manychat,keyword}'))
   ) keywords
 ) ig on true
 order by l.created_at desc,l.id;
$function$;

CREATE OR REPLACE FUNCTION public.prephub_engagement_report(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      and not private.prephub_report_cohort(l.id)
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
$function$;
