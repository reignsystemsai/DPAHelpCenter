-- Report a real queue timestamp or the next internal review. A review does not enqueue outreach.
create function private.prephub_report_timed_next(p_lead uuid,p_slot timestamptz)
returns table(label text,due_at timestamptz)
language sql stable set search_path='' as $$
  select case
    when l.archived_at is not null or l.deleted_at is not null or l.purging_at is not null then 'Archived (outreach stopped)'
    when fake.fixture then 'Internal cohort review'
    when work.label is not null then work.label
    else 'Review stage and contact eligibility'
  end, case
    when l.archived_at is not null or l.deleted_at is not null or l.purging_at is not null then null
    when fake.fixture or work.due_at is null then p_slot+interval '30 minutes'
    else work.due_at
  end
  from public.prephub_autopilot_snapshot l
  cross join lateral (select coalesce(l.assessment#>>'{test_cohort,kind}'='fake',false)
    or private.prephub_report_cohort(l.id) and coalesce(l.first_name ~* '^test[0-9]+$',false) as fixture) fake
  left join lateral (
    select j.label,j.due_at
    from (
      select 'Queued email · '||replace(case when o.event_key like 'dpa-journey:%' then o.content
        when o.event_key like 'access-recovery:%' then 'one-tap sign-in' else o.purpose end,'_',' ') label,
        o.available_at due_at,0 priority
      from public.prephub_audit_outbox o where o.lead_id=l.id and o.channel='email'
        and o.purpose='next_step' and o.status in ('pending','sending')
        and public.prephub_audit_consent_email_allowed(l.id)
      union all
      select 'Queued SMS · '||replace(coalesce(q.context->>'step',q.kind),'_',' '),q.due_at,0
      from private.prephub_sms_queue q where q.lead_id=l.id and q.status in ('queued','working')
        and q.kind<>'owner_forward' and q.expires_at>p_slot and private.prephub_sms_can_send(l.id,q.phone)
      union all
      select case when j.detail='Another outreach channel was used in the last 24 hours' then 'Contact-cap retry · '
        else 'Planned '||j.channel||' · ' end||j.step_key,j.due_at,1
      from public.prephub_autopilot_jobs j where j.lead_id=l.id and j.status in ('pending','working')
        and j.channel in ('email','sms') and j.due_at>=p_slot
        and (j.channel='email' and public.prephub_audit_allowed_email(l.id)
          or j.channel='sms' and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone)))
      union all
      select 'Journey review · '||replace(s.step,'_',' '),s.due_at,2
      from private.prephub_dpa_journey_steps s where s.lead_id=l.id and s.due_at>p_slot
        and (s.email_allowed or s.sms_allowed)
    ) j
    order by j.due_at,j.priority,j.label limit 1
  ) work on not fake.fixture
  where l.id=p_lead;
$$;
revoke all on function private.prephub_report_timed_next(uuid,timestamptz) from public,anon,authenticated;

create or replace function private.prephub_report_cohort_data(p_slot timestamptz) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('name',trim(concat_ws(' ',l.first_name,l.last_name)),'created',true,'email',lower(btrim(l.email)),
 'track',l.nurture_track,'score',l.current_readiness_score,'emails',coalesce(c.data,'[]'::jsonb),
 'sign_in_link_sent',coalesce(c.sign_in,false),'next_step',next.label,'next_at',next.due_at,
 'hot_alerts',coalesce(o.hot,0),'hot_email',coalesce(o.hot_email,'—'),'hot_phone','+16892828783','hot_sms',coalesce(o.hot_sms,0),
 'texts_to_doug',coalesce(c.sms,0),'failures',coalesce(o.failures,'[]'::jsonb)) order by l.created_at),'[]'::jsonb)
 from public.prephub_leads l
 cross join lateral private.prephub_report_timed_next(l.id,p_slot) next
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
$$;
