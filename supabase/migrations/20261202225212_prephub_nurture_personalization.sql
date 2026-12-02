create function public.prephub_nurture_state(assessment jsonb, city text, zip text, phone text)
returns text language plpgsql immutable set search_path='' as $$
declare
  npa text;
  location_state text := lower(trim(coalesce(assessment->>'state','')));
  postal text := trim(coalesce(nullif(trim(zip),''),assessment->>'zip',''));
  locality text := lower(trim(coalesce(nullif(trim(city),''),assessment->>'city','')));
  attribution text;
begin
  if location_state in ('fl','florida') then return 'FL'; end if;
  if location_state in ('ga','georgia') then return 'GA'; end if;

  -- Prefer an entered ZIP over a city-only match.
  if postal ~ '^[0-9]{5}(-[0-9]{4})?$' then
    if left(postal,3) ~ '^(32[0-9]|33[0-9]|34[124679])$' then return 'FL'; end if;
    if left(postal,3) ~ '^(30[0-9]|31[0-9]|398|399)$' then return 'GA'; end if;
  end if;

  if locality ~ '(,|[[:space:]])[[:space:]]*(fl|florida)$'
    or locality in ('miami','miami beach','orlando','tampa','fort lauderdale','ft lauderdale','hialeah',
      'st petersburg','st. petersburg','west palm beach','boca raton','cape coral','pompano beach',
      'port st lucie','port st. lucie','coral springs','pembroke pines','daytona beach','tallahassee',
      'gainesville fl','kissimmee','homestead','fort myers','clearwater','sarasota','pensacola','bradenton')
  then return 'FL'; end if;
  if locality ~ '(,|[[:space:]])[[:space:]]*(ga|georgia)$'
    or locality in ('atlanta','savannah','macon','augusta','marietta','sandy springs','alpharetta','valdosta',
      'warner robins','peachtree city','peachtree corners','johns creek','kennesaw','dunwoody','brookhaven',
      'lawrenceville','suwanee','roswell ga','athens ga','columbus ga','decatur ga')
  then return 'GA'; end if;

  attribution := lower(concat_ws(' ', assessment->>'source',assessment->>'utm_source',assessment->>'utm_campaign',
    assessment->>'campaign',assessment->>'landing_page',assessment->>'landing_path'));
  if attribution ~ '(^|[^a-z0-9])(fl|florida)([^a-z0-9]|$)'
     and attribution !~ '(^|[^a-z0-9])(ga|georgia)([^a-z0-9]|$)' then return 'FL'; end if;
  if attribution ~ '(^|[^a-z0-9])(ga|georgia)([^a-z0-9]|$)'
     and attribution !~ '(^|[^a-z0-9])(fl|florida)([^a-z0-9]|$)' then return 'GA'; end if;

  npa := substring(regexp_replace(coalesce(phone,''),'[^0-9]','','g') from '^(?:1)?([2-9][0-9]{2})[2-9][0-9]{6}$');
  if npa in ('239','305','321','324','352','386','407','448','561','645','656','689','727','728','754','772','786','813','850','863','904','941','954') then return 'FL'; end if;
  if npa in ('229','404','470','478','678','706','762','770','912','943') then return 'GA'; end if;

  return null;
end;
$$;
revoke all on function public.prephub_nurture_state(jsonb,text,text,text) from public,anon;
grant execute on function public.prephub_nurture_state(jsonb,text,text,text) to service_role,authenticated;

alter table public.prephub_leads
  add column nurture_state text generated always as (public.prephub_nurture_state(assessment,city,zip,phone)) stored;

-- Append the new field without replacing existing snapshot fields or grants.
create or replace view public.prephub_autopilot_snapshot with (security_invoker=true) as
select l.id,l.lead_id,l.first_name,l.email,l.phone,l.zip,l.assessment,
 l.created_at,l.claimed_at,l.current_readiness_score,l.updated_at,l.credit_plan_request,
 o.archived_at,o.deleted_at,o.purging_at,o.app_started,o.updated_at as operation_updated_at,
 p.call_paused,p.email_paused,p.callback_requested_at,
 a.legacy_at,a.stop_reason,
 (select max(seen_at) from public.prephub_page_presence where lead_id=l.id) as last_seen_at,
 t.task_key as next_section,
 (select max(completed_at) from public.preparation_tasks where lead_id=l.id and completed) as section_completed_at,
 (select min(first_seen) from (
   select min(r.attended_at) as first_seen from public.webinar_registrations r
   join public.prephub_autopilot_settings cfg on cfg.intro_webinar=r.webinar_id
   where r.lead_id=l.id and r.watched_percent >= 50
   union all
   select min(w.started_at) from public.webinar_watch_sessions w
   join public.prephub_autopilot_settings cfg on cfg.intro_webinar=w.webinar_id
   join public.webinars webinar on webinar.id=w.webinar_id
   where w.lead_id=l.id and w.kind='on_demand'
   and w.watched_seconds*2>=coalesce(webinar.duration_seconds,webinar.duration_minutes*60)
 ) seen) as watched_at,l.nurture_state
from public.prephub_leads l
left join public.lead_operations o on o.lead_id=l.id
left join public.prephub_contact_preferences p on p.lead_id=l.id
left join public.prephub_autopilot_leads a on a.lead_id=l.id
left join lateral(select task_key from public.preparation_tasks where lead_id=l.id and not completed order by position limit 1)t on true;

update public.prephub_publisher_settings
set business_name='The Down Payment Assistance Help Center LLC',
    mailing_address='30 N Gould St, Ste R, Sheridan, WY 82801'
where id=true;
