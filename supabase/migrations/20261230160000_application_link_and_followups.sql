-- 1. The application link in a message opens the application every time, not just the first tap.
-- Until they have saved anything, the link itself is enough. After that the file can hold private numbers, so a code goes to their own email.
create or replace function public.prephub_redeem_entry_link(p_token uuid) returns jsonb language sql security definer set search_path to '' as $$
  update private.prephub_entry_links r set redeemed_at = coalesce(r.redeemed_at, now())
  from public.prephub_autopilot_snapshot l
  where r.token_hash = extensions.digest(p_token::text,'sha256') and r.lead_id = l.id
    and r.email = lower(trim(l.email)) and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and (r.destination = 'prephub' or l.nurture_track = 'dpa')
    and (r.redeemed_at is null and r.expires_at > now()
      or r.destination = 'application' and r.expires_at > now() - interval '60 days' and not exists (select 1 from public.prephub_applications a where a.lead_id = l.id))
  returning jsonb_build_object('email',r.email,'lead_id',l.lead_id,'destination',r.destination);
$$;
create or replace function public.prephub_entry_link_owner(p_token uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('email',r.email,'lead_id',l.lead_id) from private.prephub_entry_links r join public.prephub_autopilot_snapshot l on l.id = r.lead_id
  where r.token_hash = extensions.digest(p_token::text,'sha256') and r.destination = 'application' and r.email = lower(trim(l.email)) and r.expires_at > now() - interval '60 days'
    and l.nurture_track = 'dpa' and l.archived_at is null and l.deleted_at is null and l.purging_at is null
$$;
revoke all on function public.prephub_redeem_entry_link(uuid), public.prephub_entry_link_owner(uuid) from public, anon, authenticated;
grant execute on function public.prephub_redeem_entry_link(uuid), public.prephub_entry_link_owner(uuid) to service_role;

-- 2. Test calls send the same kind of link a client gets, from the owner's own 100% ready test record.
create or replace function public.welcome_call_test_lead(p_email text) returns uuid language sql stable security definer set search_path to '' as $$
  select l.id from public.prephub_autopilot_snapshot l where lower(trim(l.email)) = 'drtglobal@gmail.com' and lower(trim(p_email)) = 'drtglobal@gmail.com' and l.nurture_track = 'dpa'
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null and not exists (select 1 from public.prephub_applications a where a.lead_id = l.id) order by l.created_at desc limit 1
$$;
revoke all on function public.welcome_call_test_lead(text) from public, anon, authenticated;
grant execute on function public.welcome_call_test_lead(text) to service_role;

-- 3. A call back set on a test call really rings the owner's phone, so it can be checked.
create or replace function private.welcome_test_callbacks() returns jsonb language plpgsql security definer set search_path to '' as $$
declare out jsonb;
begin
  with due as (update private.welcome_calls set callback_done = true where lead_id is null and result ? 'owner_test' and coalesce(result->>'scene','') = '' and not callback_done
      and callback_at between now() - interval '2 hours' and now() and phone in ('6892828783','3055189384') returning first_name, phone, email),
  put as (insert into private.welcome_calls (kind,first_name,phone,email,result) select 'callback', first_name, phone, email, '{"owner_test":true,"scene":""}' from due returning id)
  select coalesce(jsonb_agg(id),'[]') into out from put; return out;
end $$;
create or replace function private.welcome_calls_tick() returns void language plpgsql security definer set search_path to '' as $$
declare ids jsonb := public.welcome_calls_claim() || private.welcome_test_callbacks();
begin
  if jsonb_array_length(ids) > 0 then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/welcome-call', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','dial','ids',ids), timeout_milliseconds := 60000);
  end if;
end $$;
revoke all on function private.welcome_test_callbacks(), private.welcome_calls_tick() from public, anon, authenticated;

-- 4. Daisy's calendar for the Manager: every call she has set, what kind it is, and how each one went.
create or replace function public.manager_daisy_calendar() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', (select calls_on from private.welcome_call_settings where id),
    'next', coalesce((select jsonb_agg(q order by q.at) from (
      select c.lead_id id, c.first_name name, c.phone, c.callback_at at, 'callback' kind, c.result ? 'owner_test' test from private.welcome_calls c where c.callback_at > now() - interval '2 hours' and not c.callback_done and coalesce(c.result->>'scene','') = ''
      union all
      select f.lead_id, f.first_name, f.phone, (timezone('America/New_York',f.created_at)::date + 1 + s.retry_at) at time zone 'America/New_York', 'retry', false from private.welcome_calls f cross join private.welcome_call_settings s
        where s.id and f.lead_id is not null and f.kind = 'first' and (f.status = 'no_answer' or f.result->>'outcome' = 'voicemail') and f.callback_at is null
          and (timezone('America/New_York',f.created_at)::date + 1 + s.retry_at) at time zone 'America/New_York' > now() - interval '2 hours' and not exists (select 1 from private.welcome_calls c where c.lead_id = f.lead_id and c.id <> f.id)) q), '[]'),
    'done', coalesce((select jsonb_agg(jsonb_build_object('id',c.lead_id,'name',c.first_name,'phone',c.phone,'at',c.created_at,'kind',c.kind,'test',c.result ? 'owner_test','how',case when c.status = 'dialing' then 'on the phone now' when c.status = 'no_answer' then 'no answer' when c.status = 'failed' then 'didn’t go through' else coalesce(c.result->>'outcome','talked') end,'back',c.callback_at) order by c.created_at desc)
      from private.welcome_calls c where c.created_at > now() - interval '90 days' and coalesce(c.result->>'scene','') = ''), '[]'));
end $$;
revoke all on function public.manager_daisy_calendar() from public, anon;
grant execute on function public.manager_daisy_calendar() to authenticated;
