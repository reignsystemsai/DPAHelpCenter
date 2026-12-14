create table if not exists private.dot_qc_events (
  event_id text primary key,
  contact_id text not null,
  event_kind text not null check(event_kind in ('inbound','outbound','step','step_sent','tag')),
  occurred_at timestamptz not null,
  step text,
  body text,
  meta jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null default now()
);
create index if not exists dot_qc_events_contact_time on private.dot_qc_events(contact_id,occurred_at desc,event_id desc);
create index if not exists dot_qc_events_occurred on private.dot_qc_events(occurred_at desc);

create table if not exists private.dot_qc_incidents (
  id uuid primary key default gen_random_uuid(),
  contact_id text not null,
  issue text not null check(issue in ('repeat','restart','no_answer','off_script')),
  step text,
  source_event text not null,
  raised_at timestamptz not null default now(),
  coverage_started_at timestamptz,
  tagged_at timestamptz,
  draft text,
  draft_context_at timestamptz,
  posted_at timestamptz,
  approval_id uuid unique references private.doug_approvals(id),
  send_started_at timestamptz,
  send_status text check(send_status in ('sent','declined','failed','uncertain','stale','expired')),
  released_at timestamptz,
  unique(contact_id,issue,source_event)
);
create unique index if not exists dot_qc_one_active_incident on private.dot_qc_incidents(contact_id) where released_at is null;
alter table private.dot_qc_events enable row level security;
alter table private.dot_qc_incidents enable row level security;
revoke all on private.dot_qc_events,private.dot_qc_incidents from public,anon,authenticated,service_role;

create or replace function public.dot_qc_record_event(p_event jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  event_key text := p_event->>'event_id';
  contact text := p_event->>'contact_id';
  kind text := p_event->>'event_kind';
  event_at timestamptz;
  details jsonb := coalesce(p_event->'meta','{}'::jsonb);
  safe_body text;
begin
  if jsonb_typeof(p_event) is distinct from 'object' or length(p_event::text)>14000
      or event_key is null or event_key !~ '^[a-zA-Z0-9_.:-]{1,180}$'
      or contact is null or contact !~ '^[0-9]{1,16}$'
      or kind is null or kind not in ('inbound','outbound','step','step_sent','tag')
      or jsonb_typeof(details) is distinct from 'object'
      or p_event->>'occurred_at' is null then return false; end if;
  begin
    event_at := (p_event->>'occurred_at')::timestamptz;
  exception when invalid_datetime_format or datetime_field_overflow then return false;
  end;
  if not isfinite(event_at) or event_at>now()+interval '5 minutes' or event_at<now()-interval '30 days' then return false; end if;
  safe_body := left(nullif(btrim(p_event->>'body'),''),2000);
  safe_body := regexp_replace(safe_body,'[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}','[email]','gi');
  safe_body := regexp_replace(safe_body,'\m[0-9][0-9(). +\-]{6,}[0-9]\M','[number]','g');
  safe_body := regexp_replace(safe_body,'https?://[^[:space:]]+','[link]','gi');
  insert into private.dot_qc_events(event_id,contact_id,event_kind,occurred_at,step,body,meta)
    values(event_key,contact,kind,event_at,left(nullif(p_event->>'step',''),80),safe_body,details)
    on conflict(event_id) do nothing;
  return true;
end;
$$;

create or replace function public.dot_qc_is_held(p_contact_id text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.dot_qc_incidents where contact_id=p_contact_id and released_at is null);
$$;
revoke execute on function public.dot_qc_record_event(jsonb),public.dot_qc_is_held(text) from public,anon,authenticated;
grant execute on function public.dot_qc_record_event(jsonb),public.dot_qc_is_held(text) to service_role;
