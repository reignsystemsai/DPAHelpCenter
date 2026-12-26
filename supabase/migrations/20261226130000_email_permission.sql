-- Every lead form records email permission, and a form that stops recording it raises an alert.
insert into public.dpa_terms_versions(version,url,body,live_from)
select '2026-12-26',url,replace(body,'Calls and contact from our affiliate partners',
  E'Emails\nWhen you book a call or submit a form, you agree that DPA Help Center may email you about your homebuying request, your PREPHUB plan, homebuyer tips, live events and reminders. Every marketing email has an unsubscribe link, and you can stop them at any time.\nCalls and contact from our affiliate partners'),now()
from public.dpa_terms_versions where version='2026-12-20' on conflict do nothing;

alter table public.dpa_permissions drop constraint if exists dpa_permissions_channel_check;
alter table public.dpa_permissions add constraint dpa_permissions_channel_check check (channel in ('ai_call','text','email'));

-- The words each method showed. Unknown methods never count as permission.
create or replace function private.email_permission_words(p_method text) returns text language sql immutable set search_path to '' as $$
  select case p_method
    when 'optional_web_checkbox' then 'Email me PrepHub tips, webinar invitations, and reminders from DPA Help Center. I can unsubscribe at any time.'
    when 'home_button' then 'By tapping Yes, I want help, you agree to our Terms and Privacy Policy. Terms popup, Emails: DPA Help Center may email me about my homebuying request, my PREPHUB plan, homebuyer tips, live events and reminders. I can unsubscribe at any time.'
    when 'booking_button' then 'By tapping Book my call, you agree to our Terms.' end
$$;

create or replace function public.prephub_capture_marketing_consent() returns trigger language plpgsql set search_path to '' as $function$
declare evidence jsonb := new.assessment->'marketing_email_consent'; again jsonb := new.assessment#>'{latest_booking,marketing_email_consent}'; words text;
begin
  if tg_op='UPDATE' then
    if evidence is not distinct from old.assessment->'marketing_email_consent' and lower(new.email)=lower(old.email)
      and (evidence is not null or again is not distinct from old.assessment#>'{latest_booking,marketing_email_consent}') then
      return new;
    end if;
  end if;
  -- A returning person keeps their first record, so a yes given this time is read from latest_booking.
  if evidence is null then evidence := again; end if;
  words := private.email_permission_words(evidence->>'capture_method');
  if evidence->'opted_in'='true'::jsonb and evidence->>'version'='2026-12-02' and words is not null then
    new.assessment := jsonb_set(coalesce(new.assessment,'{}'::jsonb),'{marketing_email_consent}',
      jsonb_build_object('opted_in',true,'version','2026-12-02','email',lower(trim(new.email)),
        'recorded_at',now(),'capture_method',evidence->>'capture_method',
        'source',case when evidence->>'capture_method'='booking_button' then 'https://www.dpahelpcenter.com'||coalesce(new.assessment#>>'{latest_booking,landing_path}',new.assessment->>'landing_path','/') else 'https://www.dpahelpcenter.com/' end,
        'disclosure',words)
      || case when evidence->>'capture_method'='optional_web_checkbox' then '{}'::jsonb else jsonb_build_object('terms_version','2026-12-26') end);
  else
    new.assessment := new.assessment - 'marketing_email_consent';
  end if;
  return new;
end;
$function$;

-- Email joins calls and texts in the permission record. Every home form version uses the home wording.
create or replace function private.dpa_save_permissions(l public.prephub_leads)
returns void language plpgsql security definer set search_path to '' as $$
declare a jsonb := l.assessment; v jsonb := a->'voice_consent'; s jsonb := a->'sms_consent'; m jsonb := a->'marketing_email_consent';
  pg text := coalesce(nullif(a->>'landing_path',''),'/'); booking boolean; oneline boolean;
  steps boolean := coalesce(a->>'form_version' like 'home-steps-%',false);
  shown text := 'Yes, call and text me with updates about my readiness and application status. Message and data rates may apply. Reply STOP to end.';
  ticked boolean := coalesce(v->>'requested'='true',false); texts boolean := coalesce(s->>'opted_in'='true',false);
  ts timestamptz; ph text := right(regexp_replace(l.phone,'\D','','g'),10);
begin
  if m->>'recorded_at' is not null then
    insert into public.dpa_permissions(lead_id,first_name,last_name,phone,email,channel,agreed,how,wording,terms_version,page,agreed_at)
    values(l.id,l.first_name,l.last_name,ph,l.email,'email',true,case when m->>'capture_method'='optional_web_checkbox' then 'checkbox' else 'terms' end,
      m->>'disclosure',m->>'terms_version',coalesce(substring(m->>'source' from 'dpahelpcenter[.]com(/.*)$'),'/'),(m->>'recorded_at')::timestamptz)
    on conflict do nothing;
  end if;
  if v is null or v->>'received_at' is null then return; end if;
  ts := (v->>'received_at')::timestamptz;
  booking := not steps and coalesce(a->>'utm_campaign'='ig-call' and pg in ('/info/','/ig-call/'),false);
  oneline := booking and ts >= case pg when '/info/' then timestamptz '2026-12-20 16:18+00' else timestamptz '2026-12-20 08:34+00' end;
  if not booking then pg := '/'; end if;
  -- AI calls. The booking pages agree by button and Terms link; before Dec 20 11:17 AM ET /info/ had a required checkbox.
  insert into public.dpa_permissions(lead_id,first_name,last_name,phone,email,channel,agreed,how,wording,terms_version,page,agreed_at)
  values(l.id,l.first_name,l.last_name,ph,l.email,'ai_call', not steps and (booking or ticked),
    case when steps then 'not_checked' when ticked then 'checkbox' when not booking then 'not_checked' when oneline then 'terms' else 'checkbox' end,
    case when steps then 'Not asked about AI calls. The form said: ' || shown
      when oneline and not ticked then 'By tapping Book my call, you agree to our Terms.'
      else coalesce(v->>'disclosure_text','I agree to be called by DPA Help Center, including by its AI assistant Daisy, at the number provided.') end,
    case when oneline and not ticked then '2026-12-20' end, pg, ts)
  on conflict do nothing;
  -- Texts are always an optional box. The Terms say so, so the Terms never count as a yes to texts.
  if s is not null then
    insert into public.dpa_permissions(lead_id,first_name,last_name,phone,email,channel,agreed,how,wording,page,agreed_at)
    values(l.id,l.first_name,l.last_name,ph,l.email,'text',texts,case when texts then 'checkbox' else 'not_checked' end,
      case when steps then shown when oneline then 'Yes, text me a reminder so I don''t miss my call. SMS Terms' else coalesce(s->>'disclosure_text','') end,pg,ts) on conflict do nothing;
  end if;
end $$;

-- Leads from the Dec 24 form were saved with the older wording. Correct the words only, never the answer.
update public.dpa_permissions p set wording=case p.channel
    when 'text' then 'Yes, call and text me with updates about my readiness and application status. Message and data rates may apply. Reply STOP to end.'
    else 'Not asked about AI calls. The form said: Yes, call and text me with updates about my readiness and application status. Message and data rates may apply. Reply STOP to end.' end
from public.prephub_leads l where l.id=p.lead_id and p.channel in ('ai_call','text') and l.assessment->>'form_version'='home-steps-2026-12-24'
  and p.agreed_at=(l.assessment#>>'{voice_consent,received_at}')::timestamptz;

-- The people who already said yes by checkbox get the same record.
insert into public.dpa_permissions(lead_id,first_name,last_name,phone,email,channel,agreed,how,wording,page,agreed_at)
select l.id,l.first_name,l.last_name,right(regexp_replace(l.phone,'\D','','g'),10),l.email,'email',true,'checkbox',c->>'disclosure','/',(c->>'recorded_at')::timestamptz
from public.prephub_leads l cross join lateral (select l.assessment->'marketing_email_consent' c) x
where c->>'opted_in'='true' and c->>'capture_method'='optional_web_checkbox' and c->>'recorded_at' is not null on conflict do nothing;

-- Watchdog: two or more new leads from one page in a day, none with email permission, means that form stopped recording it.
create or replace function private.email_permission_watch() returns void language sql security definer set search_path to '' as $$
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
  select 'email-permission:'||regexp_replace(pg,'[^a-z0-9-]+','_','gi')||':'||(now() at time zone 'America/New_York')::date,'failed','Lead forms',
    n||' new leads from '||pg||' came in without email permission. That form is not recording it.','Ask Claude to fix the email permission on '||pg||'.','logged'
  from (select coalesce(nullif(l.assessment->>'landing_path',''),l.assessment->>'source','unknown') pg,count(*) n,
      count(*) filter(where l.assessment#>>'{marketing_email_consent,opted_in}'='true') yes
    from public.prephub_leads l where l.created_at>now()-interval '24 hours' and l.created_at>(select live_from from public.dpa_terms_versions where version='2026-12-26')
      and not public.ws_is_test_lead(l.lead_id,l.email,l.assessment) and l.assessment->>'submit_type' is distinct from 'repeat_buyer_capture' group by 1) q
  where n>=2 and yes=0 on conflict do nothing
$$;
select cron.schedule('email-permission-watch','12 * * * *','select private.email_permission_watch()');
