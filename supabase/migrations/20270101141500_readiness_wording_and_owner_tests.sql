-- 1. Doug's own test signups get the same text and call a real lead gets. Only his two phones, only his own email, only right after signup.
create or replace function private.owner_live_test(p_lead uuid) returns boolean
 language sql stable security definer set search_path to ''
as $f$
  select exists (select 1 from public.prephub_leads l left join public.lead_operations o on o.lead_id = l.id
    where l.id = p_lead and right(regexp_replace(l.phone,'\D','','g'),10) in ('6892828783','3055189384')
      and lower(btrim(l.email)) ~ '^drtglobal([+][a-z0-9._-]+)?@gmail[.]com$'
      and coalesce(l.assessment #>> '{test_cohort,is_test}','') <> 'true' and coalesce(l.assessment #>> '{manychat,is_test}','') <> 'true'
      and (l.created_at > now() - interval '30 minutes' or exists (select 1 from private.welcome_calls c where c.lead_id = l.id and c.result ? 'owner_test' and c.callback_at between now() - interval '2 hours' and now() and not c.callback_done))
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null);
$f$;
revoke all on function private.owner_live_test(uuid) from public, anon, authenticated;

-- The pause on old test texts stays. A fresh signup on his own phone is let through, once per signup.
do $do$
declare d text := pg_get_functiondef('private.prephub_pause_legacy_test_sms()'::regprocedure); a text := E'begin\n  -- Dec 19 2026:'; n text;
begin
  n := replace(d, a, E'begin\n  -- Jan 1 2027: Doug is testing. A new website signup on his own phone gets its welcome text.\n  if new.is_test and new.kind=''manual'' and new.event_key=''owner-cohort-intake:''||new.lead_id and new.context->>''round'' is null\n    and private.owner_live_test(new.lead_id) then return new; end if;\n  -- Dec 19 2026:');
  if n = d then raise exception 'Pause trigger changed, review first'; end if;
  execute n;
end $do$;

do $do$
declare d text := pg_get_functiondef('private.welcome_call_ok(uuid)'::regprocedure); n text;
begin
  n := replace(d, 'not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id)', '(private.owner_live_test(l.id) or not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id))');
  if n = d then raise exception 'welcome_call_ok changed, review first'; end if;
  execute n;
end $do$;

-- One first call per signup. For his phones only the same signup counts, so every new test rings. Marked as his test, so "stop calling me" in a test never blocks his number.
do $do$
declare d text := pg_get_functiondef('public.welcome_calls_claim()'::regprocedure); n text; m text;
begin
  n := replace(d, 'where c.lead_id = l.id or c.phone = right(regexp_replace(l.phone,''\D'','''',''g''),10) and c.lead_id is not null)', 'where c.lead_id = l.id or c.phone = right(regexp_replace(l.phone,''\D'','''',''g''),10) and c.lead_id is not null and not private.owner_live_test(l.id))');
  if n = d then raise exception 'welcome_calls_claim changed, review first'; end if;
  m := replace(n, 'put as (insert into private.welcome_calls (lead_id, kind, first_name, phone, email) select lead_id, kind, first_name, phone, email from pick', 'put as (insert into private.welcome_calls (lead_id, kind, first_name, phone, email, result) select lead_id, kind, first_name, phone, email, case when private.owner_live_test(lead_id) then ''{"owner_test":true,"scene":""}''::jsonb else ''{}''::jsonb end from pick');
  if m = n then raise exception 'welcome_calls_claim insert changed, review first'; end if;
  execute m;
end $do$;

-- 2. A text held for the night, a Sunday or a holiday waits for the next open morning instead of expiring.
create or replace function public.prephub_sms_defer(p_id uuid, p_due timestamp with time zone, p_reason text) returns void
 language sql security definer set search_path to ''
as $f$
  update private.prephub_sms_queue q set status = case when p_due is null or p_due >= x.ends then 'canceled' else 'queued' end,
    due_at = coalesce(p_due,q.due_at), expires_at = x.ends, attempted_at = null, detail = p_reason
  from (select w.id, case when p_reason = 'Recipient quiet hours' and p_due <= now() + interval '4 days' and (w.kind in ('welcome','ready','dpa_start') or w.kind like 'login\_%' or w.kind like 'step\_%')
      then greatest(w.expires_at, p_due + interval '12 hours') else w.expires_at end ends from private.prephub_sms_queue w where w.id = p_id) x
  where q.id = x.id and q.status = 'working';
$f$;

-- The two leads from last night whose welcome text was canceled while it waited for the holiday to pass.
update private.prephub_sms_queue set status = 'queued', expires_at = due_at + interval '12 hours'
  where kind = 'welcome' and status = 'canceled' and detail = 'Recipient quiet hours' and due_at > now() and not is_test;

-- 3. Credit track wording back to the readiness score.
update public.prephub_credit_journey_templates set body = 'Open your PREPHUB plan to see your readiness score and your first three credit steps.', preview = 'Your readiness score is {{readiness_score}}%' where id in ('all-day-0-email','all-day-0-email-2','all-day-0-email-3');
update public.prephub_credit_journey_templates set body = 'Open PREPHUB to see your readiness score and the four steps to finish your credit work.', no_video_body = 'Open PREPHUB to see your readiness score and the four steps to finish your credit work.' where id = 'n-day-5-email';
update public.prephub_credit_journey_templates set body = replace(body,'you’re ready to be matched to a program that works for you','your readiness score is 100%'), preview = replace(preview,'You’re ready to be matched','Your readiness score is 100%') where id in ('a-100-email','b-100-email','c-100-email','handoff-100-email','handoff-100-email-2');
update public.prephub_credit_journey_templates set body = replace(body,'You''re ready to be matched to a program.','Your readiness score just hit 100%.') where id = 'handoff-100-text';
