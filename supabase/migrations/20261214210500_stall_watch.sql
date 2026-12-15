create table private.stall_watch_events (
  id uuid primary key default gen_random_uuid(),
  site text not null check (site in ('Claude', 'ChatGPT')),
  type text not null check (type in ('draft', 'stuck', 'approval', 'question', 'error', 'quiet')),
  label text not null,
  title text not null,
  detail text not null,
  url text not null,
  opened_at timestamptz not null,
  last_event_at timestamptz not null,
  escalated_at timestamptz,
  cleared_at timestamptz,
  texted boolean not null default false,
  sms_claimed_at timestamptz,
  sms_outcome text check (sms_outcome in ('claimed', 'sent', 'failed', 'uncertain')),
  sms_provider_id text
);

create unique index stall_watch_one_open_per_thread_type
  on private.stall_watch_events (url, type) where cleared_at is null;
create index stall_watch_last_event
  on private.stall_watch_events (url, type, last_event_at desc);
create index stall_watch_daily_sms_claims
  on private.stall_watch_events (sms_claimed_at) where sms_claimed_at is not null;

create table private.stall_watch_settings (
  singleton boolean primary key default true check (singleton),
  key_digest text not null check (key_digest ~ '^[a-f0-9]{64}$')
);

alter table private.stall_watch_events enable row level security;
alter table private.stall_watch_settings enable row level security;
revoke all on private.stall_watch_events, private.stall_watch_settings from public, anon, authenticated;

create function public.stall_watch_key_allowed(p_digest text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from private.stall_watch_settings where singleton and key_digest = p_digest
  );
$$;

create function public.stall_watch_apply(p_event jsonb, p_can_text boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_at timestamptz := (p_event->>'at')::timestamptz;
  v_url text := p_event->>'url';
  v_type text := p_event->>'type';
  v_row private.stall_watch_events%rowtype;
  v_alert_key text;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_escalate boolean := coalesce((p_event->>'escalate')::boolean, false);
  v_sms_status text := 'not_requested';
begin
  perform pg_advisory_xact_lock(hashtextextended('stall-watch:' || v_url || ':' || v_type, 0));
  select * into v_row from private.stall_watch_events
  where url = v_url and type = v_type and cleared_at is null;
  if not found then
    if p_event->>'event' = 'stall_cleared' then
      return jsonb_build_object('status', 'already_cleared');
    end if;
    if exists (
      select 1 from private.stall_watch_events
      where url = v_url and type = v_type and last_event_at >= v_at
    ) then
      return jsonb_build_object('status', 'stale');
    end if;
    insert into private.stall_watch_events (site, type, label, title, detail, url, opened_at, last_event_at)
    values (p_event->>'site', v_type, p_event->>'label', p_event->>'title', p_event->>'detail', v_url,
      case when v_escalate then v_at - make_interval(secs => (p_event->>'minutes')::double precision * 60) else v_at end,
      v_at)
    returning * into v_row;
  elsif v_at < v_row.last_event_at then
    return jsonb_build_object('status', 'stale');
  end if;

  v_alert_key := 'stall-watch:' || v_row.id::text;
  if p_event->>'event' = 'stall_cleared' then
    update private.stall_watch_events
    set cleared_at = v_at, last_event_at = v_at where id = v_row.id;
    delete from public.doug_business_alerts where event_key = v_alert_key;
    return jsonb_build_object('status', 'cleared', 'id', v_row.id);
  end if;

  update private.stall_watch_events
  set label = p_event->>'label', title = p_event->>'title', detail = p_event->>'detail',
    last_event_at = v_at,
    escalated_at = case when v_escalate then coalesce(escalated_at, v_at) else escalated_at end
  where id = v_row.id returning * into v_row;

  insert into public.doug_business_alerts(event_key, kind, source, summary, next_step, sms_status)
  values (v_alert_key, case when v_type = 'approval' then 'approval_needed' else 'blocked' end,
    'Stall Watch', left(v_row.site || ' ' || v_row.label || ': ' || v_row.title, 240),
    coalesce(nullif(left(v_row.detail, 160), ''), 'Review the stalled chat.'), 'logged')
  on conflict (event_key) do update set summary = excluded.summary, next_step = excluded.next_step;

  if v_escalate then
    if v_row.sms_claimed_at is not null then
      v_sms_status := 'already_claimed';
    elsif p_can_text is not true then
      v_sms_status := 'unavailable';
    else
      -- The downstream endpoint has no idempotency support. Reserve each attempt
      -- before the call and never automatically retry an ambiguous provider outcome.
      perform pg_advisory_xact_lock(hashtextextended('stall-watch:sms-daily-cap', 0));
      v_day_start := date_trunc('day', v_now at time zone 'America/New_York') at time zone 'America/New_York';
      v_day_end := (date_trunc('day', v_now at time zone 'America/New_York') + interval '1 day')
        at time zone 'America/New_York';
      if (select count(*) from private.stall_watch_events
          where sms_claimed_at >= v_day_start and sms_claimed_at < v_day_end) >= 6 then
        v_sms_status := 'daily_cap';
      else
        update private.stall_watch_events
        set sms_claimed_at = v_now, sms_outcome = 'claimed' where id = v_row.id;
        v_sms_status := 'claimed';
      end if;
    end if;
  end if;

  return jsonb_build_object('status', 'open', 'id', v_row.id, 'sms', v_sms_status);
end;
$$;

create function public.stall_watch_sms_finish(p_id uuid, p_outcome text, p_sid text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if p_outcome not in ('sent', 'failed', 'uncertain')
    or (p_outcome = 'sent' and nullif(p_sid, '') is null) then
    return false;
  end if;
  update private.stall_watch_events
  set texted = p_outcome = 'sent', sms_outcome = p_outcome, sms_provider_id = p_sid
  where id = p_id and sms_outcome = 'claimed';
  return found;
end;
$$;

revoke execute on function public.stall_watch_key_allowed(text),
  public.stall_watch_apply(jsonb, boolean), public.stall_watch_sms_finish(uuid, text, text)
from public, anon, authenticated;
grant execute on function public.stall_watch_key_allowed(text),
  public.stall_watch_apply(jsonb, boolean), public.stall_watch_sms_finish(uuid, text, text)
to service_role;
