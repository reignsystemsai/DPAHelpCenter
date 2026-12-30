-- Call backs: a text that confirms the time, and the reason shown on Daisy's calendar.
-- Who may get it: they agreed to texts, haven't said STOP, and the number is the one on file. The owner's own test calls get it too.
create function public.welcome_callback_text(p_id uuid, p_claim boolean) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c private.welcome_calls;
begin
  select * into c from private.welcome_calls where id = p_id for update;
  if c.id is null or c.callback_at is null or c.callback_at < now() or c.callback_done or coalesce(c.result->>'scene','') <> '' or c.result->>'callback_texted_for' = c.callback_at::text then return null; end if;
  if public.ws_sms_stopped(c.phone) or exists (select 1 from public.prephub_phone_suppressions s where s.phone = '+1'||c.phone) then return null; end if;
  if not c.result ? 'owner_test' and not exists (select 1 from (select p.agreed, p.phone from public.dpa_permissions p where p.lead_id = c.lead_id and p.channel = 'text' order by p.agreed_at desc limit 1) k where k.agreed and k.phone = c.phone) then return null; end if;
  if p_claim then
    if c.status = 'dialing' then return null; end if;
    update private.welcome_calls set result = result || jsonb_build_object('callback_texted_for',c.callback_at::text,'callback_text','sending') where id = p_id;
  end if;
  return jsonb_build_object('phone',c.phone,'first',c.first_name,'at',c.callback_at);
end $$;
create function public.welcome_callback_texted(p_id uuid, p_status text, p_sid text, p_body text) returns void language plpgsql security definer set search_path to '' as $$
declare c private.welcome_calls;
begin
  update private.welcome_calls set result = result || jsonb_build_object('callback_text',p_status) where id = p_id returning * into c;
  if c.lead_id is not null then
    insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata,occurred_at)
    values (c.lead_id,'sms','outbound','twilio','daisy_callback_confirmation','Call back confirmation',left(p_body,500),p_status,p_sid,jsonb_build_object('callback_at',c.callback_at),now());
  end if;
end $$;
revoke all on function public.welcome_callback_text(uuid,boolean), public.welcome_callback_texted(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.welcome_callback_text(uuid,boolean), public.welcome_callback_texted(uuid,text,text,text) to service_role;

create or replace function public.manager_daisy_calendar() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', (select calls_on from private.welcome_call_settings where id),
    'next', coalesce((select jsonb_agg(q order by q.at) from (
      select c.lead_id id, c.first_name name, c.phone, c.callback_at at, 'callback' kind, c.result ? 'owner_test' test, case when c.result ? 'said_yes' then 'Make sure they finished the application' else 'Get the application started' end why, (select string_agg(x,' ') from jsonb_array_elements_text(coalesce(c.result->'notes','[]')) x) note, c.result->>'callback_text' text from private.welcome_calls c where c.callback_at > now() - interval '2 hours' and not c.callback_done and coalesce(c.result->>'scene','') = ''
      union all
      select f.lead_id, f.first_name, f.phone, (timezone('America/New_York',f.created_at)::date + 1 + s.retry_at) at time zone 'America/New_York', 'retry', false, 'No answer the first time', null, null from private.welcome_calls f cross join private.welcome_call_settings s
        where s.id and f.lead_id is not null and f.kind = 'first' and (f.status = 'no_answer' or f.result->>'outcome' = 'voicemail') and f.callback_at is null
          and (timezone('America/New_York',f.created_at)::date + 1 + s.retry_at) at time zone 'America/New_York' > now() - interval '2 hours' and not exists (select 1 from private.welcome_calls c where c.lead_id = f.lead_id and c.id <> f.id)) q), '[]'),
    'done', coalesce((select jsonb_agg(jsonb_build_object('id',c.lead_id,'name',c.first_name,'phone',c.phone,'at',c.created_at,'kind',c.kind,'test',c.result ? 'owner_test','how',case when c.status = 'dialing' then 'on the phone now' when c.status = 'no_answer' then 'no answer' when c.status = 'failed' then 'didn’t go through' else coalesce(c.result->>'outcome','talked') end,'back',c.callback_at,'note',(select string_agg(x,' ') from jsonb_array_elements_text(coalesce(c.result->'notes','[]')) x),'why',case c.kind when 'first' then 'New at 100% ready' when 'retry' then 'No answer the first time' else 'The time they picked' end) order by c.created_at desc)
      from private.welcome_calls c where c.created_at > now() - interval '90 days' and coalesce(c.result->>'scene','') = ''), '[]'));
end $$;

-- Income clients go to DTI Pro. It shows with the other partners; nothing is sent to them until there is a number or email for them.
create or replace function public.manager_tax_help() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  return jsonb_build_object(
    'asked', coalesce((select jsonb_object_agg(r.lead_id, r.requested_at) from private.tax_help_requests r), '{}'::jsonb),
    'partners', jsonb_build_object('tax',(select p.name from private.tax_partner p where p.enabled),
      'credit',(select p.name from private.prephub_referral_partners p where p.enabled and p.service='Credit repair' limit 1), 'income','DTI Pro'),
    'sent', coalesce((select jsonb_agg(q order by q.at desc) from (
      select t.lead_id id, 'tax' kind, t.status, coalesce(t.partner_name,(select p.name from private.tax_partner p)) partner, t.updated_at at from private.tax_help_texts t where t.who='partner' and t.status<>'skipped'
      union all
      select r.lead_id, 'credit', 'sent', p.name, r.sent_at from private.prephub_partner_referrals r join private.prephub_referral_partners p on p.key=r.partner where p.service='Credit repair' and r.sent_at is not null) q), '[]'::jsonb));
end $$;

-- A full run with the owner's own details, treated exactly like a new client. Only this spelling of his Gmail counts, and only through January 2, 2027.
create or replace function private.prephub_owner_test_contact(p_email text, p_phone text, p_channel text) returns boolean language sql stable set search_path to '' as $$
  select not (lower(btrim(coalesce(p_email,''))) = 'drt.global@gmail.com' and now() < timestamptz '2027-01-03 05:00:00+00') and (
    (p_channel='sms' and exists(select from private.prephub_owner_test_sms_numbers n where n.phone=private.prephub_e164(p_phone))) or exists(select from private.prephub_owner_test_allowlist a
    cross join lateral (select lower(btrim(p_email)) as email) candidate
    where p_channel=any(a.channels) and (
      p_channel='sms' and a.phone=private.prephub_e164(p_phone)
      or p_channel in ('email','call') and (p_channel='email' or a.phone=private.prephub_e164(p_phone))
        and (candidate.email=a.email or a.allow_aliases
          and candidate.email ~ '^[a-z0-9.]+[+][a-z0-9._+-]+@gmail[.]com$'
          and regexp_replace(candidate.email,'[+][^@]+@','@')=a.email))));
$$;
