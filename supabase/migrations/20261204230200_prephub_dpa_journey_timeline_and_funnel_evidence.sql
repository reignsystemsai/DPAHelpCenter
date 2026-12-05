CREATE OR REPLACE FUNCTION public.prephub_sms_complete(p_id uuid, p_status text, p_sid text, p_detail text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q private.prephub_sms_queue;
begin
  update private.prephub_sms_queue set status=p_status,provider_id=p_sid,detail=left(p_detail,200) where id=p_id and status='working' returning * into q;
  if q.id is null then return; end if;
  insert into public.lead_communications(id,lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata)
  values(q.id,q.lead_id,'sms','outbound','twilio',case when q.context->'dpa_journey'='true'::jsonb then 'prephub_dpa_journey_'||(q.context->>'step') else 'prephub_sms_'||q.kind end,
    (case when q.is_test then 'TEST · ' else '' end)||'PREPHUB '||q.kind||' SMS',coalesce(left(p_detail,200),''),
    case when p_status='uncertain' then 'failed' else p_status end,p_sid,jsonb_build_object('sms_queue',q.id,'test',q.is_test or private.prephub_report_cohort(q.lead_id))||
      case when q.context->'dpa_journey'='true'::jsonb then jsonb_build_object('journey_step',q.context->>'step') else '{}'::jsonb end)
  on conflict(id) do nothing;
end;
$function$;

CREATE OR REPLACE FUNCTION public.prephub_funnel_rows(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_track text DEFAULT NULL::text, p_state text DEFAULT NULL::text, p_source text DEFAULT NULL::text, p_offset integer DEFAULT 0)
 RETURNS TABLE(lead_id uuid, name text, source text, state text, primary_track text, milestones jsonb, historical_score integer, application_started boolean, preapproved boolean, under_contract boolean, closed boolean, last_progress timestamp with time zone, channels jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select f.lead_id,f.name,case when l.assessment ? 'manychat' then 'Instagram (ManyChat)' else f.source end,
    f.state,f.primary_track,f.milestones,f.historical_score,f.application_started,f.preapproved,f.under_contract,
    f.closed,f.last_progress,f.channels ||
      case when f.primary_track='dpa' then jsonb_build_object(
        'dpa_workshop_watched', exists(select from public.webinar_watch_sessions w join public.prephub_autopilot_settings s
          on s.id and s.dpa_webinar=w.webinar_id where w.lead_id=f.lead_id and w.watched_seconds>0),
        'dpa_app_opened', exists(select from public.prephub_application_starts a where a.lead_id=f.lead_id)
          or exists(select from private.prephub_application_referrals r where r.lead_id=f.lead_id and r.clicked_at is not null),
        'dpa_app_submitted',exists(select from public.prephub_applications a where a.lead_id=f.lead_id and a.submitted_at is not null))
      else '{}'::jsonb end
  from public.prephub_funnel_rows_before_manychat(p_from,p_to,p_track,p_state,p_source,p_offset) f
  join public.prephub_leads l on l.id=f.lead_id
  order by l.created_at desc,l.id;
$function$;
