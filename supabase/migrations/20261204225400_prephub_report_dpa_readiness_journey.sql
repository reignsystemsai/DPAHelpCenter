create function private.prephub_dpa_journey_counts(p_since timestamptz,p_until timestamptz)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'readiness_100',(select count(distinct lead_id) from public.prephub_funnel_milestones
   where stage='100' and reached_at>=p_since and reached_at<p_until and not private.prephub_report_cohort(lead_id)),
  'workshop_watched',(select count(distinct w.lead_id) from public.webinar_watch_sessions w
   join public.prephub_autopilot_settings s on s.id and s.dpa_webinar=w.webinar_id
   where w.lead_id is not null and w.watched_seconds>0 and w.started_at>=p_since and w.started_at<p_until
   and not private.prephub_report_cohort(w.lead_id)),
  'application_opened',(select count(distinct o.lead_id) from (
   select lead_id,created_at event_at from public.prephub_application_starts
   union all select lead_id,clicked_at from private.prephub_application_referrals
  ) o where o.event_at>=p_since and o.event_at<p_until and not private.prephub_report_cohort(o.lead_id)),
  'application_submitted',(select count(distinct lead_id) from public.prephub_applications
   where submitted_at>=p_since and submitted_at<p_until and not private.prephub_report_cohort(lead_id)),
  'messages',coalesce((select jsonb_object_agg(k,n) from (
   select channel||':'||coalesce(metadata->>'journey_step',
     case when template_key='prephub_intake_dpa_welcome' then 'ready' end,template_key) k,count(*) n
   from public.lead_communications where occurred_at>=p_since and occurred_at<p_until and direction='outbound'
    and provider_message_id is not null and (template_key like 'prephub_dpa_journey_%' or template_key='prephub_intake_dpa_welcome')
    and not private.prephub_report_cohort(lead_id) group by 1
  ) q),'{}'::jsonb))
$$;
CREATE OR REPLACE FUNCTION public.prephub_half_hour_report(p_slot timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare since timestamptz:=p_slot-interval '30 minutes';
  prior timestamptz;
  activity jsonb;
  lead_contacts jsonb;
  changes jsonb;
  next_push text;
  audit jsonb;
  report jsonb;
  email_message text;
  sms_message text;
  lead_summary text;
  failures_text text;
  changed_text text;
  recent_changes text;
  failed_items text;
  fixes text;
  email_release jsonb;
  email_release_line text;
  ad_delivery jsonb;
  verification jsonb;
  schedules jsonb;
  verification_text text;
  jobs_text text;
  cohort jsonb;
  cohort_text text;
  cohort_round jsonb;
  journey_counts jsonb;
  builders jsonb;
  builder_text text;
begin
  if p_slot>now() or p_slot<now()-interval '2 hours' then raise exception 'Report slot is outside the active reporting window'; end if;
  if not pg_try_advisory_xact_lock(59209435) then return '{"busy":true}'; end if;
  if exists(select from public.prephub_half_hour_reports h where h.slot_at=p_slot) then return '{"duplicate":true}'; end if;

  perform public.prephub_audit_enqueue_steps();
  perform public.prephub_engagement_first_touch();
  audit:=public.prephub_run_audit('light');

  select coalesce(max(slot_at),current_date::timestamptz) into prior from public.prephub_half_hour_reports;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.priority),'[]'::jsonb) into changes
    from public.prephub_build_progress p where p.changed_at>prior;
  select item into next_push from public.prephub_build_progress
    where status in ('In progress','Next') order by priority limit 1;

  select coalesce(jsonb_agg(to_jsonb(lead) order by lead.score desc,lead.name),'[]'::jsonb) into lead_contacts
  from (
    select trim(concat_ws(' ',a.first_name,a.last_name)) name,a.score,a.stall,private.prephub_e164(l.phone) phone
    from public.prephub_audit_leads a join public.prephub_leads l on l.id=a.lead_id
    where a.audited_at=(select max(audited_at) from public.prephub_audit_leads) and a.needs_doug and not private.prephub_report_cohort(a.lead_id)
    order by a.score desc,a.last_name limit 12
  ) lead;
  select coalesce(string_agg((d->>'name')||coalesce(' '||(d->>'phone'),'')||' · '||(d->>'stall'),E'\n'),'None')
    into lead_summary from jsonb_array_elements(lead_contacts) d;

  select jsonb_build_object(
    'email_sent',count(*) filter(where not private.prephub_report_cohort(lead_id) and channel='email' and direction='outbound' and provider_message_id is not null),
    'email_delivered',count(*) filter(where channel='email' and direction='outbound' and status in ('delivered','opened','clicked')),
    'opened',count(*) filter(where channel='email' and direction='outbound' and (status='opened' or metadata->>'resend_open_seen'='true')),
    'clicked',count(*) filter(where channel='email' and direction='outbound' and status='clicked'),
    'texts',count(*) filter(where channel='sms' and direction='outbound' and provider_message_id is not null and template_key not like '%owner_forward%'),
    'replies',count(*) filter(where direction='inbound' and channel in ('email','sms') and coalesce(metadata->>'keyword','MESSAGE')='MESSAGE'),
    'failed',count(*) filter(where direction='outbound' and status='failed' and channel in ('email','sms')))
  into activity from public.lead_communications where not private.prephub_report_cohort(lead_id) and occurred_at>=since and occurred_at<p_slot and metadata->>'test' is distinct from 'true';
  activity:=activity||jsonb_build_object(
    'opened',coalesce((activity->>'opened')::int,0)
      +(select count(*) from private.prephub_email_activity a join public.lead_communications c
        on c.provider_message_id=a.provider_message_id and c.channel='email'
        where a.opened_at>=since and a.opened_at<p_slot and c.metadata->>'test' is distinct from 'true' and not private.prephub_report_cohort(c.lead_id)
          and not (c.occurred_at>=since and c.occurred_at<p_slot and (c.status='opened' or coalesce(c.metadata->>'resend_open_seen'='true',false)))),
    'clicked',coalesce((activity->>'clicked')::int,0)
      +(select count(*) from private.prephub_email_activity a join public.lead_communications c
        on c.provider_message_id=a.provider_message_id and c.channel='email'
        where a.clicked_at>=since and a.clicked_at<p_slot and c.metadata->>'test' is distinct from 'true' and not private.prephub_report_cohort(c.lead_id)
          and not (c.occurred_at>=since and c.occurred_at<p_slot and c.status='clicked')));
  activity:=activity||jsonb_build_object(
    'logged_in',(select count(distinct lead_id) from public.prephub_page_presence where not private.prephub_report_cohort(lead_id) and seen_at>=since and seen_at<p_slot),
    'moved_up',(select count(distinct lead_id) from public.prephub_funnel_milestones where not private.prephub_report_cohort(lead_id) and reached_at>=since and reached_at<p_slot),
    'calls',(select count(*) from public.daisy_crm_actions where not private.prephub_report_cohort(lead_id) and kind='call' and executed_at>=since and executed_at<p_slot and provider_id is not null),
    'answered',(select count(*) from public.daisy_crm_actions where not private.prephub_report_cohort(lead_id) and kind='call' and executed_at>=since and executed_at<p_slot
      and provider_id is not null and result->>'outcome' in ('interested','callback','completed','stop')),
    'ig_sends',0,
    'ig_feed_available',false,
    'manychat_intake',(select count(*) from private.manychat_requests where not is_test and received_at>=since and received_at<p_slot and http_status<400),
    'audit_receipt_failures',(select count(*) from public.prephub_audit_outbox where status='needs_review' and created_at>=since and created_at<p_slot),
    'applied_fixes',(select count(*) from public.prephub_engagement_proposals where status in ('applied','verified') and last_seen_at>=since and last_seen_at<p_slot),
    'leads_checked',(select count(*) from public.prephub_audit_leads a where a.audited_at=(select max(audited_at) from public.prephub_audit_leads) and not private.prephub_report_cohort(a.lead_id)));
  select jsonb_build_object(
    'access_sent', count(*) filter(where template_key='prephub_access_recovery'),
    'access_delivered', count(*) filter(where template_key='prephub_access_recovery' and status in ('delivered','opened','clicked')),
    'sequence_sent', count(*) filter(where template_key like 'prephub_autopilot_%' or template_key='prephub_audit_next_step'),
    'sequence_delivered', count(*) filter(where (template_key like 'prephub_autopilot_%' or template_key='prephub_audit_next_step') and status in ('delivered','opened','clicked')),
    'access_pending', (select count(*) from public.prephub_audit_outbox where event_key like 'access-recovery:%' and status in ('pending','sending')))
  into email_release from public.lead_communications
  where channel='email' and direction='outbound' and provider_message_id is not null
    and occurred_at>=since and occurred_at<p_slot and metadata->>'test' is distinct from 'true';
  email_release_line:='One-tap sign-in batch: '||(email_release->>'access_sent')||' sent, '||
    (email_release->>'access_delivered')||' delivered, '||(email_release->>'access_pending')||' pending. '||
    'Score-based sequences: '||(email_release->>'sequence_sent')||' sent, '||(email_release->>'sequence_delivered')||' delivered.';
  select jsonb_build_object('source',source,'checked_at',captured_at,'summary',
      case when source='meta_api' and captured_at<now()-interval '70 minutes' then 'Last Meta check is older than 70 minutes. '||summary else summary end)
    into ad_delivery from public.prephub_meta_delivery_snapshot where account_id='act_615452943554029';
  select v.payload into verification from private.prephub_verification_snapshots v where v.slot_at=p_slot;
  select coalesce(jsonb_agg(to_jsonb(j) order by j.active desc,j.jobname),'[]'::jsonb) into schedules from (
    select c.jobname,c.schedule,c.active,d.status as result,
      to_char(d.start_time at time zone 'America/New_York','YYYY-MM-DD HH24:MI') as last_run_et
    from cron.job c
    left join lateral (select start_time,status from cron.job_run_details where jobid=c.jobid and start_time<p_slot
      order by start_time desc limit 1) d on true
  ) j;
  select coalesce(string_agg((j->>'jobname')||' · '||(j->>'schedule')||' UTC · '||
      case when (j->>'active')::boolean then 'enabled' else 'disabled' end||' · '||
      coalesce(j->>'last_run_et','No run')||' ET · '||coalesce(j->>'result','No result'),E'\n'),'None recorded')
    into jobs_text from jsonb_array_elements(schedules) j;
  if verification is not null then
    select string_agg((v->>'n')||'. '||(v->>'item')||' · '||(v->>'status')||' · '||(v->>'proof'),E'\n' order by (v->>'n')::int)
      into verification_text from jsonb_array_elements(verification->'items') v;
  end if;
  if (p_slot at time zone 'America/New_York')::time between time '08:00' and time '20:00' then
    cohort:=private.prephub_report_cohort_data(p_slot);
    cohort_round:=private.prephub_cohort_round_status(p_slot);
    cohort:=cohort||coalesce((select jsonb_agg(jsonb_build_object('name','Scheduled sample '||r.sample_no,'created',false,
      'expected_score',(array[100,75,0,25,50,75,100,50])[r.sample_no],
      'notes','Production intake request recorded without a lead by the report cutoff.'))
      from private.prephub_cohort_attempts r where r.slot_at=p_slot and not exists(select from public.prephub_leads l where l.lead_id=r.lead_key)),'[]'::jsonb);
    if p_slot in ('2026-12-04 22:30Z'::timestamptz,'2026-12-04 23:00Z'::timestamptz) then
    cohort:=cohort||coalesce((select jsonb_agg(jsonb_build_object('name',sample.name,'created',false,'expected_score',sample.score,
      'notes','No matching intake record found in the cohort window.'))
      from (values ('Doug TestRun1',75,''),('Doug TestRun100',100,'+doug100'),('Test02',100,'+test02'),('Test03',50,'+test03'),('Test04',0,'+test04'),('Test05',100,'+test05'),
        ('Test06',25,'+test06'),('Test07',100,'+test07'),('Test08',75,'+test08'),('Test09',0,'+test09')) sample(name,score,alias)
      where not exists (select from jsonb_array_elements(cohort) item where item->>'email'='drtglobal'||sample.alias||'@gmail.com')),'[]'::jsonb);
    end if;
    select string_agg(v->>'name'||' · '||case when v->>'created'='true' then
       coalesce(v->>'track','Track pending')||' '||coalesce(v->>'score','—')||'% · Emails: '||
       coalesce((select string_agg((e->>'template')||' '||(e->>'status')||
         case when e->>'open'='true' then ' (opened)' else '' end||case when e->>'click'='true' then ' (clicked)' else '' end,', ')
         from jsonb_array_elements(v->'emails') e),'none recorded')||
       ' · Sign-in link: '||case when v->>'sign_in_link_sent'='true' then 'sent' else 'unconfirmed' end||
       ' · Next: '||coalesce(v->>'next_step','None scheduled')||
       coalesce(' at '||to_char((v->>'next_at')::timestamptz at time zone 'America/New_York','Mon DD HH12:MI AM')||' ET','')||
       ' · Owner alert: email '||coalesce(v->>'hot_email','—')||', SMS '||coalesce(v->>'hot_sms','0')||' to (689) 282-8783. '||
       'Customer-path texts to Doug: '||coalesce(v->>'texts_to_doug','0')||
       case when jsonb_array_length(v->'failures')>0 then ' · Issues: '||(v->'failures')::text else '' end
       else 'No matching intake record' end,E'\n') into cohort_text from jsonb_array_elements(cohort) v;
  end if;
  select coalesce(jsonb_agg(to_jsonb(b) order by position),'[]'::jsonb),
    string_agg(title||' · '||state||' · '||proof,E'\n' order by position)
  into builders,builder_text from private.prephub_builder_status b;
  journey_counts:=private.prephub_dpa_journey_counts(since,p_slot);
  report:=activity||email_release||jsonb_build_object(
    'dpa_journey',journey_counts,
    'builders',builders,
    'test_cohort',cohort,'test_round',cohort_round,
    'verification',verification,'background_jobs',schedules,
    'meta_delivery',ad_delivery,
    'needs_doug_ok','[]'::jsonb,
    'build_scheduler','Supabase runs the audit and approved fixes every 30 minutes. ChatGPT scheduled tasks cannot start a new coding run every 30 minutes; unfinished implementation does not advance automatically.',
    'audited_at',now(),'slot',p_slot,'open_and_click_scope','First-party observations in the interval plus native events on emails sent in the interval; disabled native tracking contributes no opens or clicks.');

  insert into public.prephub_half_hour_reports(slot_at,metrics,need_doug,changes,next_push)
  values(p_slot,report,lead_contacts,changes,next_push);

  failures_text:='Delivery failures '||(activity->>'failed')||', missing provider receipts '||(activity->>'audit_receipt_failures')||
     ', automatic fixes recorded '||(activity->>'applied_fixes')||'.';
  select coalesce(string_agg((c->>'item')||' · '||(c->>'status')||': '||(c->>'detail'),E'\n'),'None recorded')
    into recent_changes from jsonb_array_elements(changes) c;
  select coalesce(string_agg(q.channel||' · '||q.purpose||': '||q.detail,E'\n'),'None recorded')
    into failed_items from (select channel,purpose,coalesce(detail,'Provider receipt missing') detail
      from public.prephub_audit_outbox where status='needs_review' and created_at>=since and created_at<p_slot
      order by created_at desc limit 8) q;
  select coalesce(string_agg(category||': '||problem,E'\n'),'None recorded')
    into fixes from public.prephub_engagement_proposals where status in ('applied','verified') and last_seen_at>=since and last_seen_at<p_slot;
  sms_message:='PREPHUB ' ||to_char(p_slot at time zone 'America/New_York','FMHH12:MI AM')||' ET. '||
    'Email '||(activity->>'email_sent')||' sent/'||(activity->>'email_delivered')||' delivered, '||
    (activity->>'opened')||' open/'||(activity->>'clicked')||' click. '||
    (activity->>'replies')||' replies, '||(activity->>'logged_in')||' logins, '||(activity->>'moved_up')||' moved, '||
    (activity->>'calls')||' calls, '||(activity->>'texts')||' texts, '||(activity->>'ig_sends')||' IG.'||E'\n'||
    failures_text||E'\nNeed Doug: '||left(lead_summary,245)||E'\nBuild next: '||coalesce(next_push,'Review Self-Audit');
  select coalesce(string_agg(p.area||' · '||p.item||' · '||p.status||': '||p.detail,E'\n' order by p.priority),'')
    into changed_text from public.prephub_build_progress p;
  email_message:=sms_message||E'\n\nLead activity: '||(activity->>'leads_checked')||' checked. '||
    (activity->>'answered')||' Daisy calls answered. '||(activity->>'manychat_intake')||' ManyChat intake events.'||
    E'\n\n'||email_release_line||E'\n\nMeta ad delivery\n'||coalesce(ad_delivery->>'summary','No delivery status recorded.')||E'\n\nNeed Doug\n'||lead_summary||E'\n\nDelivery issues\n'||failed_items||E'\n\nAutomatic fixes applied\n'||fixes||
    E'\n\nChanges since last report\n'||recent_changes||E'\n\nBuild Progress\n'||changed_text||
    E'\n\nNeeds Doug''s OK\n'||
    'No new send types, message copy or ad spend proposed in this report.'||
    E'\n\nBuild scheduling\n'||(report->>'build_scheduler')||
    case when verification is null then '' else
      E'\n\nVerified production status\n'||(verification->>'totals')||E'\n'||coalesce(verification_text,'')||
      E'\n\nWhat keeps moving\n'||(verification->>'automatic')||
      E'\n\nWhat needs implementation or access\n'||(verification->>'manual')||
      E'\n\nRender and scheduled tasks\n'||(verification->>'render')
    end||
    case when cohort is null then '' else E'\n\nTEST COHORT\nRound: '||coalesce(cohort_round->>'result','Not run')||' · '||
      coalesce(cohort_round->>'created','0')||'/8 saved · '||coalesce(cohort_round->>'welcome_accepted','0')||' welcome emails accepted · '||
      coalesce(cohort_round->>'hot_email','0')||' hot emails · '||coalesce(cohort_round->>'hot_sms','0')||' hot texts · '||
      coalesce(cohort_round->>'unapproved_outreach','0')||' unauthorized calls/fake texts.'||E'\n'||coalesce(cohort_text,'No test contacts found.') end||E'\n\nDPA 100% JOURNEY\n'||
    coalesce(journey_counts->>'readiness_100','0')||' reached 100%, '||coalesce(journey_counts->>'workshop_watched','0')||
    ' watched, '||coalesce(journey_counts->>'application_opened','0')||' opened application, '||
    coalesce(journey_counts->>'application_submitted','0')||' submitted. Messages: '||coalesce((journey_counts->'messages')::text,'{}')||
    E'\n\nBUILDERS AND ROUND 1 FIXES\n'||coalesce(builder_text,'No builder updates.')||E'\n\nSupabase scheduled jobs\n'||jobs_text||
    E'\n\nCron success confirms the scheduled command, with delivery and worker results reported separately.';
  insert into public.prephub_audit_outbox(event_key,channel,purpose,subject,content)
  values('half-hour:'||p_slot,'email','summary','PREPHUB 30-minute results and build progress',email_message)
  on conflict(event_key,channel) do nothing;
  return report;
end;
$function$;
