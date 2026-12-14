create table private.prephub_live_spot_sms (
  id uuid primary key default gen_random_uuid(),
  event_at timestamptz not null,
  lead_id uuid not null,
  phone text not null,
  piece text not null check (piece in ('one_hour','five_minutes')),
  is_test boolean not null,
  status text not null default 'sending' check (status in (
    'sending','accepted','delivered','undelivered','failed','uncertain','canceled'
  )),
  provider_sid text unique,
  created_at timestamptz not null default now(),
  unique (event_at, phone, piece, is_test),
  unique (event_at, lead_id, piece, is_test)
);
alter table private.prephub_live_spot_sms enable row level security;
revoke all on private.prephub_live_spot_sms from public, anon, authenticated;

create function private.prephub_live_spot_tagged(assessment jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select exists (
    select from jsonb_array_elements(
      case when jsonb_typeof(assessment->'tags') = 'array' then assessment->'tags' else '[]'::jsonb end ||
      case when jsonb_typeof(assessment#>'{manychat,tags}') = 'array'
        then assessment#>'{manychat,tags}' else '[]'::jsonb end
    ) as tags(tag)
    where tag = to_jsonb('Saved Spot - PREPHUB Live'::text)
       or tag->>'name' = 'Saved Spot - PREPHUB Live'
  );
$$;

create function private.prephub_live_spot_event() returns timestamptz
language sql stable set search_path = '' as $$
  select min((private.prephub_live_date(month_at::date) + time '19:00') at time zone 'America/New_York')
  from generate_series(
    date_trunc('month', timezone('America/New_York', now())),
    date_trunc('month', timezone('America/New_York', now())) + interval '1 month',
    interval '1 month'
  ) as months(month_at)
  where (private.prephub_live_date(month_at::date) + time '19:00') at time zone 'America/New_York' > now();
$$;

create function private.prephub_live_spot_piece(event_at timestamptz) returns text
language sql stable set search_path = '' as $$
  select case
    when now() >= event_at - interval '1 hour' and now() < event_at - interval '57 minutes' then 'one_hour'
    when now() >= event_at - interval '5 minutes' and now() < event_at - interval '2 minutes' then 'five_minutes'
  end;
$$;

create function public.prephub_live_spot_sms_ready() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.prephub_live_spot_piece(private.prephub_live_spot_event()) is not null and
    (select count(distinct piece) from private.prephub_live_spot_sms
      where is_test and phone = '+16892828783' and status = 'delivered') = 2;
$$;

create function public.prephub_live_spot_sms_claim(p_test boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  event_at timestamptz := private.prephub_live_spot_event();
  link text;
  jobs jsonb;
begin
  if not pg_try_advisory_xact_lock(59212041) then return '[]'; end if;
  if not p_test and not public.prephub_live_spot_sms_ready() then return '[]'; end if;

  select 'https://www.dpahelpcenter.com/webinar/live/?id=' || a.intro_webinar || '#invite=' || r.invite_key
  into link
  from public.prephub_autopilot_settings a
  join public.webinar_live_rooms r on r.webinar_id = a.intro_webinar
  where a.id and a.intro_webinar is distinct from a.dpa_webinar and r.invite_key ~ '^[A-Za-z0-9_-]+$';
  if link is null then raise exception 'PREPHUB Manager Live Room is unavailable'; end if;

  with candidates as (
    select distinct on (phone.value, slot.piece)
      l.id as lead_id, phone.value as phone, l.first_name, slot.piece,
      case lower(trim(coalesce(l.assessment->>'state', '')))
        when 'fl' then 'FL' when 'florida' then 'FL'
        when 'ga' then 'GA' when 'georgia' then 'GA'
        else l.nurture_state end as state
    from public.prephub_leads l
    cross join lateral (select private.prephub_e164(l.phone) as value) phone
    cross join (values ('one_hour'), ('five_minutes')) as slot(piece)
    where l.nurture_track = 'prephub'
      and phone.value ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'
      and phone.value <> '+16892681400'
      and private.prephub_sms_can_send(l.id, phone.value)
      and case when p_test then phone.value = '+16892828783' else
        phone.value <> '+16892828783'
        and private.prephub_live_spot_tagged(l.assessment)
        and slot.piece = private.prephub_live_spot_piece(event_at)
      end
      and not exists (
        select from private.prephub_live_spot_sms d
        where d.event_at = prephub_live_spot_sms_claim.event_at and d.piece = slot.piece
          and d.is_test = p_test and (d.phone = phone.value or d.lead_id = l.id)
      )
    order by phone.value, slot.piece, l.created_at desc, l.id
    limit 32
  ), claimed as (
    insert into private.prephub_live_spot_sms (event_at, lead_id, phone, piece, is_test)
    select prephub_live_spot_sms_claim.event_at, lead_id, phone, piece, p_test from candidates
    on conflict do nothing
    returning id, lead_id, phone, piece
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'phone', d.phone, 'piece', d.piece, 'first_name', c.first_name, 'state', c.state, 'link', link
  )), '[]') into jobs
  from claimed d join candidates c using (lead_id, phone, piece);
  return jobs;
end;
$$;

create function public.prephub_live_spot_sms_authorized(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from private.prephub_live_spot_sms d join public.prephub_leads l on l.id = d.lead_id
    where d.id = p_id and d.status = 'sending' and l.nurture_track = 'prephub'
      and private.prephub_sms_can_send(l.id, d.phone)
      and case when d.is_test then d.phone = '+16892828783'
        else d.event_at = private.prephub_live_spot_event()
          and d.piece = private.prephub_live_spot_piece(d.event_at)
          and private.prephub_live_spot_tagged(l.assessment)
        end
  );
$$;

create function public.prephub_live_spot_sms_result(p_id uuid, p_status text, p_sid text) returns void
language sql security definer set search_path = '' as $$
  update private.prephub_live_spot_sms
  set status = p_status, provider_sid = p_sid
  where id = p_id and (
    status = 'sending' and (
      (p_status = 'accepted' and p_sid ~ '^SM[0-9a-fA-F]{32}$')
      or (p_status in ('failed','uncertain','canceled') and p_sid is null)
    )
    or is_test and status = 'accepted' and p_sid = provider_sid
      and p_status in ('delivered','undelivered','failed')
  );
$$;

create function public.prephub_live_spot_sms_test_receipts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'piece', piece, 'sid', provider_sid, 'status', status
  ) order by piece), '[]')
  from private.prephub_live_spot_sms
  where is_test and phone = '+16892828783' and event_at = private.prephub_live_spot_event();
$$;

revoke all on function public.prephub_live_spot_sms_ready(),
  public.prephub_live_spot_sms_claim(boolean), public.prephub_live_spot_sms_authorized(uuid),
  public.prephub_live_spot_sms_result(uuid,text,text), public.prephub_live_spot_sms_test_receipts()
  from public, anon, authenticated;
grant execute on function public.prephub_live_spot_sms_ready(),
  public.prephub_live_spot_sms_claim(boolean), public.prephub_live_spot_sms_authorized(uuid),
  public.prephub_live_spot_sms_result(uuid,text,text), public.prephub_live_spot_sms_test_receipts()
  to service_role;

select cron.schedule('prephub-live-spot-reminder-sms', '* * * * *', $job$
  select net.http_post(
    url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-live-spot-sms?action=dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-prephub-live-worker', decrypted_secret),
    body := '{}'::jsonb, timeout_milliseconds := 55000
  )
  from vault.decrypted_secrets
  where name = 'prephub_live_sequence_worker' and public.prephub_live_spot_sms_ready();
$job$);
