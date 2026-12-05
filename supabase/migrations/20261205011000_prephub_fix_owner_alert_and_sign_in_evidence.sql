-- Preserve the existing owner test cases and recognize the approved direct owner intake.
create or replace function private.prephub_owner_test_alert_allowed(p_lead public.prephub_leads)
returns boolean language sql stable set search_path='' as $$
 select private.prephub_e164(p_lead.phone)='+16892828783'
  and lower(btrim(p_lead.first_name)) in ('doug','douglas')
  and (
    (
      lower(btrim(p_lead.email)) ~ '^drtglobal([+]doug[a-z0-9._-]+)?@gmail[.]com$'
      and lower(btrim(p_lead.last_name)) ~ '^testrun[0-9]+([_-][a-z0-9._-]+)?$'
      and p_lead.created_at between '2026-12-04 17:22 America/New_York'::timestamptz
        and '2026-12-04 20:00 America/New_York'::timestamptz
    )
    or (
      lower(btrim(p_lead.email))='drtglobal@gmail.com'
      and lower(btrim(p_lead.last_name))='thompson'
    )
    or (
      lower(btrim(p_lead.email)) in ('drtglobal+doug75@gmail.com','drtglobal+doug100@gmail.com')
      and lower(btrim(p_lead.last_name)) ~ '^testrun(75|100)-[a-z0-9._-]+$'
      and p_lead.assessment#>>'{test_cohort,source}'='scheduled-production-test'
      and p_lead.assessment#>>'{test_cohort,is_test}'='true'
    )
  )
$$;

-- Use receipt and secure-entry metadata for both welcome variants.
CREATE OR REPLACE FUNCTION private.prephub_report_cohort_data(p_slot timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(jsonb_build_object('name',trim(concat_ws(' ',l.first_name,l.last_name)),'created',true,'email',lower(btrim(l.email)),
 'track',l.nurture_track,'score',l.current_readiness_score,'emails',coalesce(c.data,'[]'::jsonb),
 'sign_in_link_sent',coalesce(c.sign_in,false),'next_step',coalesce(j.step_key,a.next_action),'next_at',coalesce(j.due_at,a.next_at),
 'hot_alerts',coalesce(o.hot,0),'hot_email',coalesce(o.hot_email,'—'),'hot_phone','+16892828783','hot_sms',coalesce(o.hot_sms,0),
 'texts_to_doug',coalesce(c.sms,0),'failures',coalesce(o.failures,'[]'::jsonb)) order by l.created_at),'[]'::jsonb)
 from public.prephub_leads l
 left join public.prephub_audit_leads a on a.lead_id=l.id
 left join lateral(select step_key,due_at from public.prephub_autopilot_jobs where lead_id=l.id and status='pending'
   and channel in ('email','sms') and (step_key not in ('welcome','dpa-welcome') or not exists (
     select from public.lead_communications c where c.lead_id=l.id and c.provider_message_id is not null
      and c.template_key in ('prephub_intake_welcome','prephub_intake_dpa_welcome')
      and c.status in ('sent','delivered','opened','clicked'))) order by due_at limit 1)j on true
 left join lateral(select jsonb_agg(jsonb_build_object('template',template_key,'status',status,'open',status='opened' or
    exists(select from private.prephub_email_activity a where a.provider_message_id=m.provider_message_id and a.opened_at is not null),
    'click',status='clicked' or exists(select from private.prephub_email_activity a where a.provider_message_id=m.provider_message_id and a.clicked_at is not null)))
    filter(where channel='email') data,bool_or(channel='email' and provider_message_id is not null and status in ('sent','delivered','opened','clicked')
    and ((template_key in ('prephub_intake_dpa_welcome','prephub_intake_welcome')
      and metadata->'secure_entry_link_sent'='true'::jsonb)
      or template_key in ('prephub_access_recovery','prephub_login','prephub_login_link'))) sign_in,
    count(*) filter(where channel='sms' and status in ('sent','delivered') and private.prephub_e164(l.phone)='+16892828783') sms
    from public.lead_communications m where m.lead_id=l.id and m.direction='outbound')c on true
 left join lateral(select count(*) filter(where purpose='ready' and status='sent') hot,
    count(*) filter(where purpose='ready' and status='sent' and channel='sms') hot_sms,
    string_agg(distinct case when sent_at>='2026-12-04T22:32:47.995Z' then 'drtglobal@gmail.com' else 'info@dpahelpcenter.com (prior route)' end,', ')
      filter(where purpose='ready' and status='sent' and channel='email') hot_email,
    jsonb_agg(detail) filter(where status in ('needs_review','blocked') and detail is not null) failures
    from public.prephub_audit_outbox where lead_id=l.id)o on true
 where private.prephub_report_cohort(l.id)
 and (
   (l.assessment#>>'{test_cohort,round_key}')=to_char(p_slot at time zone 'UTC','YYYYMMDDHH24MI') or
   (l.assessment#>>'{test_cohort,source}' is distinct from 'scheduled-production-test'
    and l.created_at between case when p_slot in ('2026-12-04 22:30Z'::timestamptz,'2026-12-04 23:00Z'::timestamptz)
      then '2026-12-04 22:19Z'::timestamptz else p_slot-interval '30 minutes' end and p_slot)
 )
$function$;
