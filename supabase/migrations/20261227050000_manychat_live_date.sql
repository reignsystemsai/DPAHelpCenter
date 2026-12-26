-- PREPHUB Live is the last Tuesday of every month at 7 PM ET. The Instagram DM reads its date from the
-- ManyChat field "PREPHUB Live Date"; this keeps that field on the next event, moving on at 7 PM like the sign-up page.
create table if not exists private.manychat_live_date (
  id boolean primary key default true check (id),
  label text, request_id bigint, requested_at timestamptz, confirmed_at timestamptz, wrong_since timestamptz, alerted_for text
);
alter table private.manychat_live_date enable row level security;
revoke all on private.manychat_live_date from public, anon, authenticated;
insert into private.manychat_live_date (id) values (true) on conflict do nothing;

create or replace function private.next_prephub_live(p_now timestamptz default now()) returns date language sql stable set search_path to '' as $$
  select case when p_now < ((d.ev + time '19:00') at time zone 'America/New_York') then d.ev
    else private.prephub_live_date((date_trunc('month', d.ev) + interval '1 month')::date) end
  from (select private.prephub_live_date((p_now at time zone 'America/New_York')::date) ev) d
$$;

create or replace function private.manychat_live_date_tick() returns void language plpgsql security definer set search_path to '' as $$
declare s private.manychat_live_date; want text := to_char(private.next_prephub_live(), 'FMMon FMDD'); token text; ingest text; r record;
begin
  select * into s from private.manychat_live_date where id for update;
  if s.label is distinct from want then
    update private.manychat_live_date set label = want, request_id = null, confirmed_at = null, wrong_since = now() where id returning * into s;
  elsif s.request_id is not null then
    select h.status_code, h.content into r from net._http_response h where h.id = s.request_id;
    if r.status_code = 200 and r.content like '%"status":"success"%' then
      update private.manychat_live_date set confirmed_at = now(), request_id = null, wrong_since = null where id returning * into s;
    end if;
  end if;
  -- Written again once a day, so a hand edit in ManyChat corrects itself.
  if s.confirmed_at > now() - interval '24 hours' then return; end if;
  if s.wrong_since is null then update private.manychat_live_date set wrong_since = now() where id returning * into s; end if;
  select decrypted_secret::jsonb->>'manychatKey' into token from vault.decrypted_secrets where name = 'prephub_instagram_draft_pilot';
  if token is not null then
    update private.manychat_live_date set requested_at = now(), request_id = net.http_post(
      url := 'https://api.manychat.com/fb/page/setBotFieldByName',
      headers := jsonb_build_object('Authorization','Bearer '||token,'Content-Type','application/json','accept','application/json'),
      body := jsonb_build_object('field_name','PREPHUB Live Date','field_value',want), timeout_milliseconds := 15000) where id;
  end if;
  if s.wrong_since < now() - interval '30 minutes' and s.alerted_for is distinct from want
     and extract(hour from now() at time zone 'America/New_York') between 7 and 21 then
    update private.manychat_live_date set alerted_for = want where id;
    select decrypted_secret into ingest from vault.decrypted_secrets where name = 'doug_business_alerts_ingest_key';
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/doug-business-alerts',
      headers := jsonb_build_object('Content-Type','application/json','x-business-alerts-key',ingest),
      body := jsonb_build_object('event_key','dm-live-date:'||want,'kind','failed','source','PREPHUB Live',
        'summary','The Instagram DM could not change its PREPHUB Live date to '||want||'.','next_step','Open Claude and say: fix the live date in the DM.'),
      timeout_milliseconds := 25000);
  end if;
end $$;
revoke all on function private.next_prephub_live(timestamptz), private.manychat_live_date_tick() from public, anon, authenticated;
select cron.schedule('manychat-live-date', '*/5 * * * *', 'select private.manychat_live_date_tick()');
