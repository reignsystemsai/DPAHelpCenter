-- Preserve literal Instagram state answers while preventing a fallback to phone area code.
CREATE OR REPLACE FUNCTION public.prephub_nurture_state(assessment jsonb, city text, zip text, phone text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  npa text;
  location_state text := lower(trim(coalesce(assessment->>'state','')));
  postal text := trim(coalesce(nullif(trim(zip),''),assessment->>'zip',''));
  locality text := lower(trim(coalesce(nullif(trim(city),''),assessment->>'city','')));
  attribution text;
begin
  if location_state in ('fl','florida') then return 'FL'; end if;
  if location_state in ('ga','georgia') then return 'GA'; end if;
  if location_state='unknown' and assessment#>'{manychat,state_unknown}'='true'::jsonb then
    return null;
  end if;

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
$function$;

CREATE OR REPLACE FUNCTION public.manychat_upsert(p_request uuid, p_lead jsonb, p_event timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  matched public.prephub_leads;
  email_match uuid;
  phone_match uuid;
  instagram_match uuid;
  contact_match uuid;
  selected_id uuid;
  action text := 'updated';
  test boolean := coalesce((p_lead->>'is_test')::boolean,false);
  source_label constant text := 'Instagram (ManyChat)';
  profiles jsonb;
begin
  -- Handle simultaneous deliveries before checking all contact identifiers.
  perform pg_advisory_xact_lock(24560,1793);

  select l.id into email_match from public.prephub_leads l
  where lower(l.email)=p_lead->>'email' and (l.lead_id like 'DPA-MC-TEST-%')=test
  order by (l.user_id is not null) desc,l.created_at desc,l.id limit 1;

  select l.id into phone_match from public.prephub_leads l
  where l.phone<>'' and right(regexp_replace(l.phone,'[^0-9]','','g'),10)=right(p_lead->>'phone',10)
    and (l.lead_id like 'DPA-MC-TEST-%')=test
  order by (l.id=email_match) desc nulls last,(l.user_id is not null) desc,l.created_at desc,l.id limit 1;

  select l.id into instagram_match from public.prephub_leads l
  where l.assessment ? 'manychat' and l.assessment#>>'{manychat,ig_user_id}'=p_lead->>'ig_user_id'
    and (l.lead_id like 'DPA-MC-TEST-%')=test
  limit 1;

  select l.id into contact_match from public.prephub_leads l
  where l.assessment ? 'manychat' and l.assessment#>>'{manychat,manychat_contact_id}'=p_lead->>'manychat_contact_id'
    and (l.lead_id like 'DPA-MC-TEST-%')=test
  limit 1;

  selected_id:=coalesce(email_match,phone_match,instagram_match,contact_match);
  if exists(select 1 from unnest(array[email_match,phone_match,instagram_match,contact_match]) as m(id)
    where m.id is not null and m.id<>selected_id) then
    insert into private.manychat_requests values(p_request,now(),409,'identifier_conflict',null,p_lead->>'source',p_lead->>'interest',test);
    return jsonb_build_object('ok',false,'conflict',true);
  end if;

  if selected_id is not null then
    select * into matched from public.prephub_leads where id=selected_id for update;
    if exists(select 1 from public.lead_operations where lead_id=selected_id
      and (archived_at is not null or deleted_at is not null or purging_at is not null))
      or (matched.assessment#>>'{manychat,ig_user_id}' is not null and matched.assessment#>>'{manychat,ig_user_id}'<>p_lead->>'ig_user_id')
      or (matched.assessment#>>'{manychat,manychat_contact_id}' is not null and matched.assessment#>>'{manychat,manychat_contact_id}'<>p_lead->>'manychat_contact_id') then
      insert into private.manychat_requests values(p_request,now(),409,'record_needs_review',null,p_lead->>'source',p_lead->>'interest',test);
      return jsonb_build_object('ok',false,'conflict',true);
    end if;
  end if;

  profiles:=coalesce(matched.assessment->'manychat','{}'::jsonb)||
    jsonb_build_object('ig_user_id',p_lead->>'ig_user_id','ig_username',p_lead->>'ig_username',
      'manychat_contact_id',p_lead->>'manychat_contact_id','source',p_lead->>'source','interest',p_lead->>'interest','is_test',test)
    ||case when p_lead ? 'state_raw' then jsonb_build_object(
      'state_raw',p_lead->>'state_raw','state_unknown',p_lead->>'state'='unknown') else '{}'::jsonb end
    ||case when p_lead->>'interest'='live' and (selected_id is null or lower(matched.email)=p_lead->>'email')
      then jsonb_build_object('live_requested_at',now(),'live_email',p_lead->>'email') else '{}'::jsonb end;

  if selected_id is null then
    action:='created';
    profiles:=profiles||jsonb_build_object('awaiting_readiness',true);
    insert into public.prephub_leads(lead_id,email,first_name,last_name,phone,route,assessment)
    values ('DPA-MC-'||case when test then 'TEST-' else '' end||gen_random_uuid(),
      p_lead->>'email',p_lead->>'first_name',p_lead->>'last_name',p_lead->>'phone','prephub',
      jsonb_build_object('state',p_lead->>'state','source',source_label,'manychat',profiles))
    returning * into matched;
  else
    -- Keep the existing email, phone, recorded consent and score on matched accounts.
    update public.prephub_leads
      set first_name=coalesce(nullif(first_name,''),p_lead->>'first_name'),
          last_name=coalesce(nullif(last_name,''),p_lead->>'last_name'),
          assessment=assessment||jsonb_build_object('state',p_lead->>'state','source',source_label,'manychat',profiles)
      where id=selected_id returning * into matched;
  end if;

  if not test then
    if action='created' then
      insert into private.manychat_mail(lead_id,step,recipient)
      values(matched.id,'welcome',matched.email) on conflict do nothing;
    end if;
    -- A registration invitation requires the submitted DM email to match the record.
    if p_lead->>'interest'='live' and matched.nurture_track='prephub'
        and lower(matched.email)=p_lead->>'email' and p_event>now() then
      insert into private.manychat_mail(lead_id,step,event_at,recipient)
      values(matched.id,'live-'||extract(epoch from p_event)::bigint,p_event,matched.email) on conflict do nothing;
    end if;
  end if;

  insert into private.manychat_requests values (p_request,now(),200,action,matched.id,p_lead->>'source',p_lead->>'interest',test);
  return jsonb_build_object('ok',true,'lead_id',matched.lead_id,
    'created',action='created','updated',action='updated','track',matched.nurture_track);
end;
$function$;
