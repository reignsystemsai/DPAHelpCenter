create table private.instagram_dm_backbone_state (
  contact_id text not null,
  pilot boolean not null,
  fields jsonb not null default '{}'::jsonb,
  follow_up_date date,
  follow_up_subject text,
  primary key (contact_id, pilot),
  check (contact_id ~ '^[0-9]{1,30}$'),
  check (jsonb_typeof(fields) = 'object')
);

create table private.instagram_dm_backbone_events (
  contact_id text not null,
  pilot boolean not null,
  event_id text not null,
  primary key (contact_id, pilot, event_id),
  check (event_id ~ '^[A-Za-z0-9:._-]{1,180}$')
);

-- This service-only request returns the minimum readiness fields for one active email match.
create function public.instagram_dm_backbone_status(p_email text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with matches as (
    select l.id, l.first_name, l.current_readiness_score as score, l.focus_areas
    from public.prephub_leads l
    join public.lead_operations o on o.lead_id = l.id
    where nullif(p_email, '') is not null and lower(btrim(l.email)) = p_email
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  ), unique_match as (
    select * from matches where (select count(*) from matches) = 1 and score between 0 and 100
  )
  select jsonb_build_object(
    'name', first_name,
    'score', score,
    'areaKeys', (
      select coalesce(jsonb_agg(area order by position), '[]'::jsonb)
      from (values
        (1,'credit',array['credit']), (2,'income',array['dti','income']),
        (3,'work',array['employment','job']), (4,'taxes',array['taxes'])
      ) as a(position, area, keys)
      where score < 100 and focus_areas && keys
    )
  )
  from unique_match
$$;

create function public.instagram_dm_backbone_save(
  p_contact text, p_pilot boolean, p_event text, p_fields jsonb, p_timeline_days integer default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  verified_lead uuid;
  reminder_script uuid;
  reminder_date date;
  plan_subject text;
  saved private.instagram_dm_backbone_state;
  queued boolean := false;
begin
  if p_contact !~ '^[0-9]{1,30}$' or p_event !~ '^[A-Za-z0-9:._-]{1,180}$'
    or jsonb_typeof(p_fields) is distinct from 'object' then
    raise exception 'Invalid Instagram event';
  end if;

  insert into private.instagram_dm_backbone_events(contact_id,pilot,event_id)
  values (p_contact,p_pilot,p_event)
  on conflict do nothing;
  if not found then return jsonb_build_object('status','duplicate'); end if;

  insert into private.instagram_dm_backbone_state as s(contact_id,pilot,fields)
  values (p_contact,p_pilot,p_fields)
  on conflict(contact_id,pilot) do update set fields = s.fields || excluded.fields
  returning * into saved;

  if p_timeline_days in (14,30,90,180) and not p_pilot then
    plan_subject := case saved.fields->>'plan'
      when 'credit' then 'credit'
      when 'income' then 'income and debts'
      when 'work' then 'work history'
      when 'taxes' then 'taxes'
    end;
    select x.lead_id into verified_lead
    from private.dot_prephub_links x
    join public.prephub_autopilot_snapshot l on l.id = x.lead_id
    where x.contact_id = p_contact and not x.is_test
      and public.prephub_audit_allowed_email(l.id);
    select s.id into reminder_script
    from public.prephub_outreach_scripts s
    join private.prephub_dated_email_release r on r.id
      and r.reviewed_content_digest = encode(sha256(convert_to(s.content::text,'UTF8')),'hex')
    where s.channel = 'email' and s.script_key = 'prep_reminder'
      and s.content ->> 'style' = 'dpa_email_brand'
    order by s.version desc limit 1;

    if verified_lead is not null and reminder_script is not null and plan_subject is not null then
      reminder_date := (now() at time zone 'America/New_York')::date + p_timeline_days;
      update private.instagram_dm_backbone_state
      set follow_up_date = reminder_date, follow_up_subject = plan_subject
      where contact_id = p_contact and not pilot;

      insert into public.prephub_followup_jobs(lead_id,step_key,channel,script_id,due_at,status,reason,evidence)
      values (verified_lead, 'dot-follow-up:backbone:' || p_contact || ':' || md5(p_event),
        'email', reminder_script, (reminder_date + time '09:00') at time zone 'America/New_York',
        'pending', 'Instagram timeline check-in',
        jsonb_build_object('source_event_id',p_event,'subject',plan_subject,'contact_id',p_contact))
      on conflict(lead_id,step_key) do nothing;
      queued := found;
    end if;
  end if;
  return jsonb_build_object('status','saved','check_in_queued',queued);
end
$$;

revoke all on function public.instagram_dm_backbone_status(text)
  from public, anon, authenticated;
revoke all on function public.instagram_dm_backbone_save(text,boolean,text,jsonb,integer)
  from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_status(text)
  to service_role;
grant execute on function public.instagram_dm_backbone_save(text,boolean,text,jsonb,integer)
  to service_role;

-- Persist the selected state before the first invite, then retrieve it for the next invite.
create function public.instagram_dm_backbone_invite_state(p_contact text, p_pilot boolean, p_state text)
returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if p_state in ('FL','GA') then
    insert into private.instagram_dm_backbone_state as saved(contact_id,pilot,fields)
    values (p_contact,p_pilot,jsonb_build_object('state',p_state))
    on conflict (contact_id,pilot) do update set fields = saved.fields || excluded.fields;
    return p_state;
  end if;
  return (
    select s.fields->>'state' from private.instagram_dm_backbone_state s
    where s.contact_id = p_contact and s.pilot = p_pilot
  );
end;
$$;
revoke all on function public.instagram_dm_backbone_invite_state(text,boolean,text) from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_invite_state(text,boolean,text) to service_role;

-- Use the same branded sender and daily nurture deduplication for the new flow.
CREATE OR REPLACE FUNCTION private.prephub_dated_email_candidates(p_date date)
 RETURNS TABLE(job_id uuid, lead_id uuid, email text, first_name text, follow_up_subject text, interest_token text, script jsonb, contact_id text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select distinct on (lower(trim(l.email))) j.id,j.lead_id,lower(trim(l.email)),l.first_name,
    j.evidence->>'subject',j.interest_token,s.content,x.contact_id::text
  from public.prephub_followup_jobs j
  join private.dot_prephub_links x on x.lead_id=j.lead_id and x.contact_id::text=j.evidence->>'contact_id'
  left join public.prephub_dot_ig_agent_thread t on t.contact_id=x.contact_id
    and j.step_key not like 'dot-follow-up:backbone:%'
  left join private.instagram_dm_backbone_state b on b.contact_id=x.contact_id and not b.pilot
    and j.step_key like 'dot-follow-up:backbone:%' and not x.is_test
  join public.prephub_outreach_scripts s on s.id=j.script_id
  join public.prephub_autopilot_snapshot l on l.id=j.lead_id
  where j.step_key like 'dot-follow-up:%'
    and j.status='pending' and j.channel='email'
    and j.due_at>=((p_date+time '00:00') at time zone 'America/New_York')
    and j.due_at<(((p_date+1)+time '00:00') at time zone 'America/New_York')
    and (
      (t.fields->>'follow_up_date'=p_date::text and j.evidence->>'subject'=t.fields->>'follow_up_subject'
        and nullif(btrim(t.fields->>'timeline'),'') is not null)
      or (b.follow_up_date=p_date and j.evidence->>'subject'=b.follow_up_subject
        and nullif(btrim(b.fields->>'timeline'),'') is not null)
    )
    and nullif(j.evidence->>'source_event_id','') is not null
    and not coalesce(j.admin_paused,false)
    and j.evidence->>'subject' ~* '(^|[^a-z])(tax|taxes|credit|job|work|employment|income|debt)([^a-z]|$)'
    and s.script_key='prep_reminder' and s.content->>'style'='dpa_email_brand'
    and encode(sha256(convert_to(s.content::text,'UTF8')),'hex')=
      (select reviewed_content_digest from private.prephub_dated_email_release where id)
    and public.prephub_audit_allowed_email(j.lead_id)
  order by lower(trim(l.email)), j.created_at desc, j.id
$function$;
