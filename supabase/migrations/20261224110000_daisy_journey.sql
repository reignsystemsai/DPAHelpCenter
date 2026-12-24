-- Daisy on the call journey: her own tables, switches and schedule. Every switch starts off, so this sends and dials nothing by itself.
create table public.daisy_journey_settings (
  id boolean primary key default true check (id), calls_on boolean not null default false, texts_on boolean not null default false, emails_on boolean not null default false,
  started_at timestamptz, updated_at timestamptz not null default now());
insert into public.daisy_journey_settings default values;
-- The rhythm starts for everyone the first time something is switched on, so nobody gets a pile of late messages.
create function private.daisy_journey_started() returns trigger language plpgsql set search_path to '' as $$
begin
  if (new.calls_on or new.texts_on or new.emails_on) and not (old.calls_on or old.texts_on or old.emails_on) then new.started_at := now(); end if;
  new.updated_at := now(); return new;
end $$;
create trigger daisy_journey_started before update on public.daisy_journey_settings for each row execute function private.daisy_journey_started();

-- Wording changed on the Scripts page, like 'D3.say'. Anything not here uses the original.
create table public.daisy_journey_edits (field text primary key check (field ~ '^[SCTID][1-9]\.(say|vm|txt|mail[012]|[0-9])$'), words text not null check (length(words) between 1 and 1500), updated_by uuid, updated_at timestamptz not null default now());
create table public.daisy_journey_calls (
  id uuid primary key default gen_random_uuid(), lead_id uuid references public.prephub_leads(id) on delete cascade, spot text not null, mode text not null check (mode in ('phone', 'loop', 'practice')),
  status text not null, sid text, transcript jsonb not null default '[]', result jsonb not null default '{}', created_at timestamptz not null default now(), ended_at timestamptz,
  check (mode <> 'phone' or lead_id is not null));
create unique index daisy_journey_one_call on public.daisy_journey_calls (lead_id) where status = 'dialing' and mode = 'phone';
create index daisy_journey_calls_lead on public.daisy_journey_calls (lead_id, created_at desc);
alter table public.daisy_journey_settings enable row level security;
alter table public.daisy_journey_edits enable row level security;
alter table public.daisy_journey_calls enable row level security;
revoke all on public.daisy_journey_settings, public.daisy_journey_edits, public.daisy_journey_calls from anon, authenticated;

-- Everyone in the DPA Department, the steps they took, what reached them on every channel, and what they agreed to. Server only.
create function public.daisy_journey_people(p_lead uuid default null) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select l.id, btrim(l.first_name) as first_name, l.email, private.prephub_e164(l.phone) as phone, l.zip,
      upper(coalesce(nullif(l.nurture_state, ''), l.assessment->>'state', '')) as state,
      coalesce(l.dpa_entered_at, l.created_at) as ready_at,
      (select max(a.created_at) from public.prephub_application_starts a where a.lead_id is null and lower(a.email) = lower(l.email)) as asked_at,
      case when o.app_started then coalesce((select min(a.occurred_at) from public.prephub_application_audit a where a.lead_id = l.id and a.event = 'created'),
        (select min(a.started_at) from public.prephub_application_access a where a.lead_id = l.id), o.updated_at) end as started_at,
      o.application_submitted_at as submitted_at,
      coalesce((select min(e.created_at) from public.prephub_workflow_events e where e.lead_id = l.id and e.event_type = 'manager_lender_preapproval'), case when o.preapproval_received then o.updated_at end) as approved_at,
      (select min(e.created_at) from public.prephub_workflow_events e where e.lead_id = l.id and e.event_type = 'manager_met_agent') as met_at,
      (select min(s.at) from (select b.starts_at as at from public.ws_bookings b where b.status <> 'canceled' and b.canceled_at is null and b.starts_at > now()
          and (lower(b.client_email) = lower(l.email) or private.prephub_e164(b.client_phone) = private.prephub_e164(l.phone))
        union all select d.slot from private.doug_live_bookings d where d.lead_id = l.id and d.completed_at is null and d.slot > now()) s) as next_call_at,
      public.prephub_audit_can_call(l.id, private.prephub_e164(l.phone)) as can_call,
      private.prephub_sms_can_send(l.id, private.prephub_e164(l.phone)) as can_text,
      public.prephub_audit_consent_email_allowed(l.id) as can_email,
      last.callback_at, last.person_wanted,
      (select coalesce(jsonb_agg(t order by t.at), '[]'::jsonb) from (
        select case c.channel when 'sms' then 'sms' else c.channel end as ch, c.direction = 'outbound' as out, c.occurred_at as at,
            c.template_key = 'prephub_sms_manual' and exists (select 1 from private.prephub_sms_queue m where m.id = c.id and m.context ? 'actor') as hand
          from public.lead_communications c where c.lead_id = l.id and c.channel in ('sms', 'email', 'call') and c.direction in ('inbound', 'outbound')
            and (c.status not in ('failed', 'canceled') or c.template_key like 'daisy_journey_%') and c.template_key not in ('daisy_manager_call', 'prephub_sms_owner_forward') and coalesce(c.metadata->>'keyword', '') not in ('STOP', 'START')
        union all select 'call', true, a.executed_at, false from public.daisy_crm_actions a where a.lead_id = l.id and a.kind = 'call' and a.executed_at is not null and a.status not in ('cancelled', 'failed')
        -- A try that failed still counts as a try, so nothing repeats every few minutes.
        union all select 'call', true, j.created_at, false from public.daisy_journey_calls j where j.lead_id = l.id and j.mode = 'phone' and j.status in ('failed', 'lost')
        union all select 'call', true, k.at, true from (select e.lead_id, e.created_at as at from public.ws_lead_events e where e.kind = 'call_tap' union all select w.lead_id, w.started_at from public.ws_calls w) k
          join public.ws_leads w on w.id = k.lead_id where lower(w.email) = lower(l.email)
        union all select 'sms', x.direction = 'out', x.created_at, x.direction = 'out' from public.ws_texts x join public.ws_leads w on w.id = x.lead_id where lower(w.email) = lower(l.email)
      ) t) as touches
    from public.prephub_leads l join public.lead_operations o on o.lead_id = l.id
    left join lateral (select (j.result->>'callback_at')::timestamptz as callback_at, (select max(h.result->>'person_wanted')::timestamptz from public.daisy_journey_calls h where h.lead_id = l.id and h.mode = 'phone') as person_wanted
      from public.daisy_journey_calls j where j.lead_id = l.id and j.mode = 'phone' and j.status = 'done' order by j.created_at desc limit 1) last on true
    where (p_lead is null or l.id = p_lead) and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and (l.nurture_track = 'dpa' or (o.app_started and coalesce(array_length(l.focus_areas, 1), 0) = 0))
      and l.email not ilike '%drtglobal%' and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment)
  ) q $$;
revoke all on function public.daisy_journey_people(uuid) from public, anon, authenticated;
grant execute on function public.daisy_journey_people(uuid) to service_role;

-- The Scripts page: saved wording, the switches, who agreed to Daisy's calls, and her latest calls.
create function public.manager_journey_daisy() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'words', coalesce((select jsonb_object_agg(e.field, e.words) from public.daisy_journey_edits e), '{}'::jsonb),
    'on', (select jsonb_build_object('calls', s.calls_on, 'texts', s.texts_on, 'emails', s.emails_on) from public.daisy_journey_settings s),
    'can_call', coalesce((select jsonb_object_agg(p->>'id', p->'can_call') from jsonb_array_elements(public.daisy_journey_people()) p), '{}'::jsonb),
    'last', coalesce((select jsonb_object_agg(c.lead_id, jsonb_build_object('at', c.created_at, 'outcome', c.result->>'outcome', 'callback_at', c.result->>'callback_at', 'person', c.result ? 'person_wanted', 'notes', c.result->'notes'))
      from (select distinct on (j.lead_id) j.* from public.daisy_journey_calls j where j.mode = 'phone' and j.status = 'done' order by j.lead_id, j.created_at desc) c), '{}'::jsonb));
end $$;
create function public.manager_journey_words(p_field text, p_words text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  if coalesce(btrim(p_words), '') = '' then delete from public.daisy_journey_edits where field = p_field; return; end if;
  insert into public.daisy_journey_edits(field, words, updated_by) values (p_field, btrim(p_words), auth.uid())
  on conflict (field) do update set words = excluded.words, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke all on function public.manager_journey_daisy(), public.manager_journey_words(text, text) from public, anon;
grant execute on function public.manager_journey_daisy(), public.manager_journey_words(text, text) to authenticated;

select cron.schedule('daisy-journey', '*/5 * * * *', $cron$
  select net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/daisy-journey',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-secret', public.prephub_autopilot_secret()), body := '{"action":"tick"}'::jsonb, timeout_milliseconds := 60000)
  where exists (select 1 from public.daisy_journey_settings where calls_on or texts_on or emails_on)
$cron$);
