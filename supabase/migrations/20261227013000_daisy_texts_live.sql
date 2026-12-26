-- Daisy answers client texts. Off until switched on in private.daisy_text_control.
create table private.daisy_text_control (singleton boolean primary key default true check (singleton), enabled boolean not null default false, updated_at timestamptz not null default now());
insert into private.daisy_text_control default values;
create table private.daisy_text_turns (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null, inbound_id uuid not null unique, created_at timestamptz not null default now(), claimed_at timestamptz,
  outcome text, reply text, link text, step text, note text, queue_id uuid, finished_at timestamptz
);
create index daisy_text_turns_lead on private.daisy_text_turns (lead_id, created_at desc);
alter table private.daisy_text_control enable row level security;
alter table private.daisy_text_turns enable row level security;
revoke all on private.daisy_text_control, private.daisy_text_turns from public, anon, authenticated;

create function private.daisy_text_received() returns trigger language plpgsql security definer set search_path to '' as $$
declare turn uuid;
begin
  if new.channel <> 'sms' or new.direction <> 'inbound' or new.provider <> 'twilio' or new.template_key <> 'prephub_sms_reply'
    or new.metadata->>'keyword' is distinct from 'MESSAGE' then return new; end if;
  if not exists (select 1 from private.daisy_text_control where enabled) then return new; end if;
  begin
    insert into private.daisy_text_turns (lead_id, inbound_id) values (new.lead_id, new.id) on conflict do nothing returning id into turn;
    if turn is not null then
      perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/daisy-texts', body := jsonb_build_object('turn', turn), headers := '{"content-type":"application/json"}'::jsonb);
    end if;
  exception when others then null; -- Daisy can never get in the way of a text being received.
  end;
  return new;
end $$;
create trigger zz_daisy_text_received after insert on public.lead_communications for each row execute function private.daisy_text_received();

create function public.daisy_text_turn_start(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare t private.daisy_text_turns; ph text; talk jsonb;
begin
  update private.daisy_text_turns set claimed_at = now() where id = p_id and claimed_at is null and created_at > now() - interval '15 minutes' returning * into t;
  if t.id is null then return '{"go":false}'; end if;
  if not exists (select 1 from private.daisy_text_control where enabled) then
    update private.daisy_text_turns set outcome = 'off', finished_at = now() where id = p_id; return '{"go":false}'; end if;
  if exists (select 1 from private.daisy_text_turns n where n.lead_id = t.lead_id and n.created_at > t.created_at) then
    update private.daisy_text_turns set outcome = 'newer_text', finished_at = now() where id = p_id; return '{"go":false}'; end if;
  select phone into ph from public.prephub_leads where id = t.lead_id;
  select coalesce(jsonb_agg(jsonb_build_object('who', q.who, 'text', q.body, 'link', q.link, 'action', q.act) order by q.at), '[]'::jsonb) into talk from (
    select * from (
      select c.occurred_at at, case when c.direction = 'inbound' then 'person' when d.id is not null then 'daisy' else 'system' end who,
        coalesce(d.reply, c.summary, '') body, d.link, d.outcome act
      from public.lead_communications c left join private.daisy_text_turns d on d.queue_id = c.id
      where c.lead_id = t.lead_id and c.channel = 'sms' and c.occurred_at > now() - interval '7 days' and c.template_key is distinct from 'prephub_sms_owner_forward'
        and c.status not in ('failed', 'canceled', 'queued') and c.metadata->>'keyword' is distinct from 'STOP'
      union all
      select x.created_at, 'team', x.body, null, null from public.ws_texts x
      where x.direction = 'out' and x.created_at > now() - interval '7 days' and right(regexp_replace(x.client_phone, '\D', '', 'g'), 10) = right(regexp_replace(ph, '\D', '', 'g'), 10)
    ) a order by a.at desc limit 24) q;
  return jsonb_build_object('go', true, 'person', public.daisy_text_person(ph), 'thread', talk);
end $$;

create function public.daisy_text_turn_finish(p_id uuid, p_action text, p_body text, p_reply text, p_link text, p_step text, p_note text) returns text
language plpgsql security definer set search_path to '' as $$
declare t private.daisy_text_turns; ph text; person text; result text := p_action; job uuid; job_sql text;
begin
  select * into t from private.daisy_text_turns where id = p_id and claimed_at is not null and outcome is null for update;
  if t.id is null then return 'closed'; end if;
  select private.prephub_e164(phone), coalesce(nullif(btrim(first_name), ''), 'A client') into ph, person from public.prephub_leads where id = t.lead_id;
  -- Check again right before replying: things may have changed while she was thinking.
  if p_action in ('continue', 'end', 'handoff') then
    if not exists (select 1 from private.daisy_text_control where enabled) then result := 'off';
    elsif exists (select 1 from private.daisy_text_turns n where n.lead_id = t.lead_id and n.created_at > t.created_at) then result := 'newer_text';
    elsif exists (select 1 from public.ws_texts x where x.direction = 'out' and x.created_at > t.created_at and right(regexp_replace(x.client_phone, '\D', '', 'g'), 10) = right(ph, 10)) then result := 'team_is_on_it';
    elsif not private.prephub_sms_can_send(t.lead_id, ph) then result := 'no_text_permission';
    elsif (select count(*) from private.daisy_text_turns n where n.lead_id = t.lead_id and n.queue_id is not null and n.created_at > now() - interval '24 hours') >= 10 then result := 'daily_limit';
    elsif btrim(coalesce(p_body, '')) = '' or length(p_body) > 520 then result := 'error';
    else
      insert into private.prephub_sms_queue (lead_id, phone, event_key, kind, due_at, expires_at, context)
      values (t.lead_id, ph, 'daisy-text:' || t.id, 'manual', now(), now() + interval '18 hours', jsonb_build_object('body', p_body, 'daisy_text', t.id)) returning id into job;
    end if;
  elsif p_action = 'stop' then
    -- They asked us to stop in their own words. Same effect as texting STOP.
    insert into private.prephub_sms_suppression (phone, stopped) values (ph, true) on conflict (phone) do update set stopped = true, updated_at = now();
    update private.prephub_sms_queue set status = 'canceled', detail = 'Recipient opted out' where phone = ph and status = 'queued';
  end if;
  update private.daisy_text_turns set outcome = result, reply = nullif(p_reply, ''), link = p_link, step = p_step, note = left(p_note, 500), queue_id = job, finished_at = now() where id = p_id;
  -- Answered or nothing to answer: off the needs-reply list. Anything else stays there for a person.
  if job is not null and result <> 'handoff' or result in ('silent', 'stop') then
    update private.prephub_sms_threads set pending_since = null where lead_id = t.lead_id and last_inbound_at <= t.created_at + interval '5 seconds'; end if;
  if result in ('handoff', 'error', 'daily_limit') then
    insert into public.doug_business_alerts (event_key, kind, source, summary, next_step, sms_status)
    values ('daisy-text:' || t.id, 'reminder', 'Daisy texts', left(person || ' needs a person. ' || coalesce(nullif(p_note, ''), 'Daisy passed this one to the team.'), 240), 'Open Texts in the Manager and reply.', 'logged') on conflict do nothing;
  end if;
  -- Send now instead of waiting for the next five-minute run.
  if job is not null then
    select command into job_sql from cron.job where jobname = 'prephub-sms-minute' and active;
    if job_sql is not null then begin execute job_sql; exception when others then null; end; end if;
  end if;
  return result;
end $$;
revoke all on function private.daisy_text_received(), public.daisy_text_turn_start(uuid), public.daisy_text_turn_finish(uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.daisy_text_turn_start(uuid), public.daisy_text_turn_finish(uuid, text, text, text, text, text, text) to service_role;
