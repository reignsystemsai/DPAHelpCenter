-- The home page form has one line above the button, and the tap on Yes, I want help is the yes to calls, texts and emails.
-- It is recorded as the button it was, never as a box they checked. Yeses from the older switch stay exactly as they are.
alter table public.dpa_permissions drop constraint dpa_permissions_how_check;
alter table public.dpa_permissions add constraint dpa_permissions_how_check check (how in ('checkbox','button','terms','not_checked'));
insert into public.dpa_terms_versions(version,url,body,live_from)
select '2026-12-30',url,replace(replace(replace(body,'Effective December 20, 2026','Effective December 30, 2026'),
  'Messaging consent is optional. It is separate from requesting assistance and is never a condition of purchase or receiving services. ',
  'When you tap “Yes, I want help” on our homebuyer form, you agree to receive these texts. On our booking pages, texts are a separate choice. Consent is never a condition of purchase. To get help without texts, call or email us. '),
  'including by automated or AI-assisted calls.','including by automated or AI-assisted calls, even if your number is on a do-not-call list.'),now()
from public.dpa_terms_versions where version='2026-12-26' on conflict do nothing;

create or replace function private.contact_line() returns text language sql immutable set search_path to '' as $$ select 'By clicking “Yes, I want help,” you agree to be contacted by DPA Help Center by call, text and email about buying a home, including automated calls and texts and our virtual assistant, even if your number is on a do-not-call list. Reply STOP to end texts. Your consent is not required to buy.'::text $$;
revoke all on function private.contact_line() from public, anon, authenticated;

create or replace function private.email_permission_words(p_method text) returns text language sql immutable set search_path to '' as $$
  select case p_method
    when 'optional_web_checkbox' then 'Email me PrepHub tips, webinar invitations, and reminders from DPA Help Center. I can unsubscribe at any time.'
    when 'home_button' then 'By tapping Yes, I want help, you agree to our Terms and Privacy Policy. Terms popup, Emails: DPA Help Center may email me about my homebuying request, my PREPHUB plan, homebuyer tips, live events and reminders. I can unsubscribe at any time.'
    when 'contact_button' then private.contact_line()||' Terms and Privacy Policy. Terms popup, Emails: DPA Help Center may email me about my homebuying request, my PREPHUB plan, homebuyer tips, live events and reminders. I can unsubscribe at any time.'
    when 'booking_button' then 'By tapping Book my call, you agree to our Terms.' end
$$;

-- Each rule keeps its live wording; only the part that names how the yes was given changes. A rule that no longer matches stops the release.
do $do$
declare r record; d text;
begin
  for r in select * from (values
    ('public.prephub_capture_marketing_consent()', $$jsonb_build_object('terms_version','2026-12-26')$$, $$jsonb_build_object('terms_version',case when evidence->>'capture_method'='contact_button' then '2026-12-30' else '2026-12-26' end)$$),
    ('private.form_finish_may(public.form_started,text)', $$s.contact_wording = 'Yes, I want calls and texts to help me get access to down payment assistance'$$, $$s.contact_wording in ('Yes, I want calls and texts to help me get access to down payment assistance', private.contact_line())$$),
    ('private.event_call_ok(uuid,text)', $$k.how = 'checkbox'$$, $$k.how in ('checkbox','button')$$),
    ('private.prephub_sms_can_send(uuid,text)', $$l.assessment #>> '{sms_consent,disclosure_version}'='2026-12-01'$$, $$l.assessment #>> '{sms_consent,disclosure_version}' in ('2026-12-01','2026-12-30')$$),
    ('private.prephub_sms_can_send(uuid,text)', $$l.assessment #>> '{sms_consent,capture_method}'='optional_web_checkbox'$$, $$l.assessment #>> '{sms_consent,capture_method}' in ('optional_web_checkbox','contact_button')$$),
    ('public.prephub_outreach_access(text,text)', $$l.assessment #>> '{sms_consent,disclosure_version}'='2026-12-01'$$, $$l.assessment #>> '{sms_consent,disclosure_version}' in ('2026-12-01','2026-12-30')$$),
    ('public.prephub_outreach_access(text,text)', $$l.assessment #>> '{sms_consent,capture_method}'='optional_web_checkbox'$$, $$l.assessment #>> '{sms_consent,capture_method}' in ('optional_web_checkbox','contact_button')$$),
    ('public.prephub_outreach_access(text,text)', $$recent.assessment #>> '{sms_consent,disclosure_version}'='2026-12-01'$$, $$recent.assessment #>> '{sms_consent,disclosure_version}' in ('2026-12-01','2026-12-30')$$),
    ('private.dpa_save_permissions(public.prephub_leads)', $$texts boolean := coalesce(s->>'opted_in'='true',false);$$, $$texts boolean := coalesce(s->>'opted_in'='true',false); button boolean := coalesce(s->>'capture_method'='contact_button',false);$$),
    ('private.dpa_save_permissions(public.prephub_leads)', $$case when named and texts then 'checkbox' when steps$$, $$case when named and texts and button then 'button' when named and texts then 'checkbox' when steps$$),
    ('private.dpa_save_permissions(public.prephub_leads)', $$case when named then shown || '. Terms popup, Calls:$$, $$case when named and button then private.contact_line() || ' Terms popup, Calls: I agree to be called by DPA Help Center, including automated calls and calls from its AI assistant Daisy, at the number provided, even if it is on a do-not-call list. I can ask to stop at any time.' when named then shown || '. Terms popup, Calls:$$),
    ('private.dpa_save_permissions(public.prephub_leads)', $$texts,case when texts then 'checkbox' else 'not_checked' end$$, $$texts,case when texts and button then 'button' when texts then 'checkbox' else 'not_checked' end$$),
    ('private.dpa_save_permissions(public.prephub_leads)', $$case when steps then shown when oneline$$, $$case when steps and button then private.contact_line() when steps then shown when oneline$$)
  ) v(f, was, now_is) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not found once in %: %', r.f, r.was; end if;
    execute replace(d, r.was, r.now_is);
  end loop;
  d := pg_get_functiondef('public.form_start(jsonb)'::regprocedure);
  if d not like '%left(p->>''contact_wording'',300)%' or d not like '%left(p->>''agreed_text'',300)%' then raise exception 'form_start changed'; end if;
  execute replace(replace(d, $$left(p->>'contact_wording',300)$$, $$left(p->>'contact_wording',600)$$), $$left(p->>'agreed_text',300)$$, $$left(p->>'agreed_text',600)$$);
end $do$;
