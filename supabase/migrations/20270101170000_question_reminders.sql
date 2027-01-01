-- A friendly reminder for anyone who stopped with questions left in their PREPHUB: days 2, 5 and 10, then once a week until they finish.
-- Email each time. One text, on day 2. The number comes from questionsLeft, which PREPHUB saves every time their list changes.
create table private.question_reminder_settings (id boolean primary key default true check (id), sending boolean not null default true);
insert into private.question_reminder_settings (id) values (true);
create table private.question_reminders (id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.prephub_leads(id) on delete cascade, quiet_on date not null, day integer not null, channel text not null check (channel in ('sms','email')),
  status text not null default 'claimed', left_n integer, words text, provider_id text, created_at timestamptz not null default now(), sent_at timestamptz, unique (lead_id, quiet_on, day, channel));
alter table private.question_reminder_settings enable row level security; alter table private.question_reminders enable row level security;
revoke all on private.question_reminder_settings, private.question_reminders from public, anon, authenticated;

create function private.question_reminder_day(p_age integer) returns integer language sql immutable set search_path to '' as $$
  select case when p_age >= 17 then 10 + ((p_age - 10) / 7) * 7 when p_age >= 10 then 10 when p_age >= 5 then 5 when p_age >= 2 then 2 end;
$$;
-- Everyone it may write to right now. Coming back, finishing, replying or opting out takes them off. Checked again at the moment of sending.
create function private.question_reminder_people() returns table (lead_id uuid, n integer, quiet_on date, age integer, day integer, emails boolean, texts boolean)
language sql stable security definer set search_path to '' as $$
  select q.lead_id, q.n, q.quiet_on, q.age, private.question_reminder_day(q.age), public.prephub_audit_allowed_email(q.lead_id),
    private.prephub_sms_can_send(q.lead_id, private.prephub_e164(q.phone)) and not exists (select from private.question_reminders r where r.lead_id = q.lead_id and r.channel = 'sms' and r.status = 'sent' and r.sent_at > now() - interval '14 days')
  from (select l.id lead_id, l.phone, w.n, (timezone('America/New_York', w.quiet))::date quiet_on, (timezone('America/New_York', now()))::date - (timezone('America/New_York', w.quiet))::date age
    from (select distinct on (b.lead_id) b.lead_id, (b.content#>>'{credit_inputs,questionsLeft,n}')::integer n, private.prephub_quiet_since(b.lead_id, (b.content#>>'{credit_inputs,questionsLeft,at}')::timestamptz) quiet
      from public.prephub_credit_workbooks b where b.content#>>'{credit_inputs,questionsLeft,n}' ~ '^[0-9]{1,2}$' and b.content#>>'{credit_inputs,questionsLeft,at}' ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$' order by b.lead_id, b.updated_at desc) w
    join public.prephub_leads l on l.id = w.lead_id
    where w.n > 0 and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id)) q
  where q.age between 2 and 400;
$$;
create function public.question_reminders_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare out jsonb; et time := timezone('America/New_York', now())::time;
begin
  perform pg_advisory_xact_lock(hashtext('question_reminders'));
  if not (select sending from private.question_reminder_settings where id) or et not between '11:00' and '16:59' then return '[]'; end if;
  insert into private.question_reminders (lead_id, quiet_on, day, channel, left_n)
    select p.lead_id, p.quiet_on, p.day, c.channel, p.n from private.question_reminder_people() p cross join lateral (select 'email' channel where p.emails union all select 'sms' where p.texts and p.day = 2) c
    -- Not on the same day as anything else from us. It gets one more day to find room, then it waits for the next one.
    where p.age - p.day <= 1 and not exists (select from public.lead_communications m where m.lead_id = p.lead_id and m.direction = 'outbound' and m.channel in ('sms','email') and m.status <> 'failed' and m.occurred_at > now() - interval '20 hours' and coalesce(m.template_key,'') not in ('prephub_login_link','prephub_sms_owner_forward','question_reminder'))
      and not exists (select from private.question_reminders r where r.lead_id = p.lead_id and r.status = 'sent' and r.sent_at > now() - interval '40 hours')
  on conflict (lead_id, quiet_on, day, channel) do nothing;
  select coalesce(jsonb_agg(id), '[]') into out from (select id from private.question_reminders where status = 'claimed' and created_at > now() - interval '2 hours' order by created_at limit 8) q;
  return out;
end $$;
create function public.question_reminders_job(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare j private.question_reminders; p record; l public.prephub_leads;
begin
  update private.question_reminders set status = 'sending' where id = p_id and status = 'claimed' returning * into j; if j.id is null then return null; end if;
  select * into p from private.question_reminder_people() q where q.lead_id = j.lead_id; select * into l from public.prephub_leads where id = j.lead_id;
  if p.lead_id is null or p.quiet_on <> j.quiet_on or j.channel = 'sms' and not p.texts or j.channel = 'email' and not p.emails then update private.question_reminders set status = 'canceled' where id = p_id; return null; end if;
  update private.question_reminders set left_n = p.n where id = p_id;
  return jsonb_build_object('id', j.id, 'channel', j.channel, 'day', j.day, 'n', p.n, 'lead', l.id, 'first', nullif(initcap(btrim(l.first_name)), ''), 'phone', private.prephub_e164(l.phone), 'email', lower(btrim(l.email)));
end $$;
create function public.question_reminders_result(p_id uuid, p_status text, p_provider text, p_subject text, p_words text) returns void language plpgsql security definer set search_path to '' as $$
declare j private.question_reminders;
begin
  update private.question_reminders set status = p_status, provider_id = p_provider, words = left(p_words, 2000), sent_at = case when p_status = 'sent' then now() end where id = p_id and status = 'sending' returning * into j; if j.id is null then return; end if;
  insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata,occurred_at)
  values (j.lead_id,j.channel,'outbound',case j.channel when 'sms' then 'twilio' else 'resend' end,'question_reminder',p_subject,left(p_words,500),p_status,p_provider,jsonb_build_object('day',j.day,'left',j.left_n),now());
end $$;
create function private.question_reminders_tick() returns void language plpgsql security definer set search_path to '' as $$
declare ids jsonb := public.question_reminders_claim();
begin
  if jsonb_array_length(ids) > 0 then perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-reminders', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('ids',ids), timeout_milliseconds := 60000); end if;
end $$;
revoke all on function private.question_reminder_day(integer), private.question_reminder_people(), private.question_reminders_tick(), public.question_reminders_claim(), public.question_reminders_job(uuid), public.question_reminders_result(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.question_reminders_claim(), public.question_reminders_job(uuid), public.question_reminders_result(uuid,text,text,text,text) to service_role;
select cron.schedule('question-reminders', '*/10 * * * *', 'select private.question_reminders_tick()');
