create table private.dot_assessment_attribution (
  lead_key text primary key check (lead_key ~ '^DPA-IG-[a-f0-9]{32}$'),
  contact_id text not null,
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$')
);

create table private.dot_contact_events (
  id uuid primary key default gen_random_uuid(),
  contact_id text not null references public.prephub_dot_ig_agent_thread(contact_id) on delete cascade,
  kind text not null check (kind in ('assessment','registration','check_in')),
  source_key text not null,
  created_at timestamptz not null default now(),
  due_at timestamptz not null,
  status text not null default 'queued' check (status in ('queued','dispatching','handed_to_manychat','review','suppressed')),
  claimed_at timestamptz,
  review_reason text,
  unique(kind,source_key)
);

alter table private.dot_contact_events enable row level security;
alter table private.dot_assessment_attribution enable row level security;
revoke all on private.dot_contact_events,private.dot_assessment_attribution from public,anon,authenticated;

create function public.dot_check_assessment_attribution(p_contact text,p_lead_key text,p_fingerprint text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_contact not in ('391446899','1410084545') or p_lead_key !~ '^DPA-IG-[a-f0-9]{32}$'
    or p_fingerprint !~ '^[a-f0-9]{64}$' then return false; end if;
  if not exists (select 1 from public.prephub_dot_ig_agent_thread where contact_id=p_contact) then return false; end if;
  insert into private.dot_assessment_attribution(lead_key,contact_id,fingerprint)
    values (p_lead_key,p_contact,p_fingerprint) on conflict do nothing;
  return exists (select 1 from private.dot_assessment_attribution
    where lead_key=p_lead_key and contact_id=p_contact and fingerprint=p_fingerprint);
end;
$$;

create function public.dot_record_contact_event(p_contact text,p_kind text,p_source uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  linked uuid;
begin
  if p_contact not in ('391446899','1410084545') or p_kind not in ('assessment','registration') then return false; end if;
  perform 1 from public.prephub_dot_ig_agent_thread where contact_id=p_contact for update;
  if not found then return false; end if;
  if p_kind='assessment' then
    if not exists (select 1 from public.prephub_leads l
      join private.dot_assessment_attribution a on a.lead_key=l.lead_id and a.contact_id=p_contact
      where l.id=p_source) then return false; end if;
    linked := private.dot_prephub_linked_lead(p_contact,true);
    if linked is null and not exists (
      select 1 from public.prephub_leads
      where assessment#>>'{manychat,manychat_contact_id}'=p_contact
    ) then
      update public.prephub_leads set assessment=assessment||'{"dot_pilot_attribution":true}'::jsonb where id=p_source;
      insert into private.dot_prephub_links (contact_id,is_test,lead_id) values (p_contact,true,p_source)
        on conflict do nothing;
    end if;
  elsif not exists (select 1 from public.webinar_registrations where id=p_source) then
    return false;
  end if;
  insert into private.dot_contact_events(contact_id,kind,source_key,due_at)
  values (p_contact,p_kind,p_source::text,now() + case when p_kind='assessment' then interval '1 minute' else interval '0' end)
  on conflict do nothing;
  return found;
end;
$$;

-- Tagged owner-pilot assessments can be read through their contact-bound association.
-- Preserve the existing test markers and prevent lookup-by-email from adding this marker.
create or replace function private.dot_prephub_test_lead(l public.prephub_leads)
returns boolean language sql immutable set search_path='' as $$
  select l.lead_id like 'DPA-MC-TEST-%'
    or coalesce(l.assessment#>>'{manychat,is_test}'='true',false)
    or coalesce(l.assessment#>>'{test_cohort,is_test}'='true',false)
    or coalesce(l.assessment->>'owner_test'='true',false)
    or (l.lead_id ~ '^DPA-IG-[a-f0-9]{32}$' and coalesce(l.assessment->>'dot_pilot_attribution'='true',false));
$$;

create function private.dot_schedule_start_checkin() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  day_text text := new.fields->>'start_date';
  scheduled timestamptz;
  event_key text;
begin
  if new.contact_id not in ('391446899','1410084545')
    or day_text is not distinct from old.fields->>'start_date'
    or day_text is null or day_text !~ '^\d{4}-\d{2}-\d{2}$' then return new; end if;
  begin
    scheduled := (day_text::date + 1 + time '09:00') at time zone 'America/New_York';
  exception when datetime_field_overflow or invalid_datetime_format then return new;
  end;
  event_key := new.contact_id||':'||day_text;
  update private.dot_contact_events set status='suppressed',review_reason='start date changed'
    where contact_id=new.contact_id and kind='check_in' and status in ('queued','review','dispatching') and source_key<>event_key;
  insert into private.dot_contact_events(contact_id,kind,source_key,due_at)
    values (new.contact_id,'check_in',event_key,greatest(now(),scheduled))
    on conflict do nothing;
  return new;
end;
$$;
revoke execute on function private.dot_schedule_start_checkin() from public,anon,authenticated;
create trigger dot_schedule_start_checkin after update of fields on public.prephub_dot_ig_agent_thread
  for each row execute function private.dot_schedule_start_checkin();

create function private.dot_contact_event_blocker(event private.dot_contact_events) returns text
language plpgsql stable set search_path='' as $$
declare
  thread public.prephub_dot_ig_agent_thread;
  report text;
begin
  select * into thread from public.prephub_dot_ig_agent_thread where contact_id=event.contact_id;
  report := case event.kind when 'assessment' then thread.fields->>'last_reported_score_at'
    when 'registration' then thread.fields->>'last_reported_registration_at' end;
  if report is not null and report::timestamptz>=event.created_at then return 'already reported'; end if;
  if thread.handoff then return 'human owns thread'; end if;
  if thread.fields->>'dot_provider_inbound_at' is null
    or (thread.fields->>'dot_provider_inbound_at')::timestamptz>now()
    or (thread.fields->>'dot_provider_inbound_at')::timestamptz<=now()-interval '24 hours' then
    return 'outside 24 hours or provider timestamp unavailable';
  end if;
  return null;
end;
$$;
revoke execute on function private.dot_contact_event_blocker(private.dot_contact_events) from public,anon,authenticated;

create function public.dot_claim_due_contact_event() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  event private.dot_contact_events;
  blocker text;
begin
  update private.dot_contact_events set status='review',review_reason='provider handoff needs verification'
    where status='dispatching' and claimed_at<now()-interval '10 minutes';
  for event in
    select * from private.dot_contact_events
    where status='queued' and due_at<=now() order by due_at limit 20 for update skip locked
  loop
    perform 1 from public.prephub_dot_ig_agent_thread where contact_id=event.contact_id for update skip locked;
    if not found then continue; end if;
    if exists (select 1 from private.dot_contact_events
      where contact_id=event.contact_id and status='dispatching') then continue; end if;
    blocker := private.dot_contact_event_blocker(event);
    if blocker is not null then
      update private.dot_contact_events set status=case when blocker='already reported' then 'suppressed' else 'review' end,
        review_reason=blocker where id=event.id;
      continue;
    end if;
    update private.dot_contact_events set status='dispatching',claimed_at=now() where id=event.id;
    return jsonb_build_object('id',event.id,'contact_id',event.contact_id);
  end loop;
  return null;
end;
$$;

create function public.dot_take_contact_event(p_contact text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  event private.dot_contact_events;
  blocker text;
  readiness jsonb;
begin
  perform 1 from public.prephub_dot_ig_agent_thread where contact_id=p_contact for update;
  select * into event from private.dot_contact_events where contact_id=p_contact and status='dispatching'
    order by claimed_at limit 1 for update skip locked;
  if not found then return null; end if;
  blocker := private.dot_contact_event_blocker(event);
  if blocker is not null then
    update private.dot_contact_events set status=case when blocker='already reported' then 'suppressed' else 'review' end,
      review_reason=blocker where id=event.id;
    return null;
  end if;
  if event.kind='assessment' then
    select jsonb_build_object('score',l.current_readiness_score,'gaps',l.focus_areas) into readiness
    from public.prephub_leads l join private.dot_assessment_attribution a on a.lead_key=l.lead_id and a.contact_id=p_contact
    left join public.lead_operations o on o.lead_id=l.id
    where l.id=event.source_key::uuid and o.deleted_at is null and o.archived_at is null and o.purging_at is null;
    if readiness is null then
      update private.dot_contact_events set status='review',review_reason='assessment unavailable' where id=event.id;
      return null;
    end if;
  end if;
  update private.dot_contact_events set status='handed_to_manychat' where id=event.id;
  return jsonb_build_object('id',event.id,'kind',event.kind,'readiness',readiness);
end;
$$;

create function public.dot_fail_contact_event(p_event uuid) returns void
language sql security definer set search_path='' as $$
  update private.dot_contact_events set status='review',review_reason='provider trigger could not be confirmed'
    where id=p_event and status in ('dispatching','handed_to_manychat');
$$;

create function public.dot_contact_review_queue() returns setof jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',id,'contact_id',contact_id,'kind',kind,'due_at',due_at,'reason',review_reason)
  from private.dot_contact_events where status='review' order by due_at desc;
$$;

revoke execute on function public.dot_check_assessment_attribution(text,text,text),
  public.dot_record_contact_event(text,text,uuid),public.dot_claim_due_contact_event(),
  public.dot_take_contact_event(text),public.dot_fail_contact_event(uuid),
  public.dot_contact_review_queue() from public,anon,authenticated;
grant execute on function public.dot_check_assessment_attribution(text,text,text),
  public.dot_record_contact_event(text,text,uuid),public.dot_claim_due_contact_event(),
  public.dot_take_contact_event(text),public.dot_fail_contact_event(uuid),
  public.dot_contact_review_queue() to service_role;

select cron.schedule('prephub-dot-event-worker','* * * * *',$worker$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='dot_ig_worker_url' limit 1),
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',s.decrypted_secret),
    body:='{}'::jsonb,timeout_milliseconds:=10000
  )
  from vault.decrypted_secrets s where s.name='dot_ig_worker_secret'
    and exists (select 1 from vault.decrypted_secrets where name='dot_ig_worker_url');
$worker$);
