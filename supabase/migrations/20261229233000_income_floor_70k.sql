-- One income mark for the whole system: $70,000 household income. Change it here and nowhere else in the database.
-- Under it: PREPHUB, the live event and an honest reason. No slot on Doug's calendar. Anyone may still apply.
create or replace function private.income_floor() returns numeric language sql immutable set search_path to '' as $f$ select 70000::numeric $f$;
revoke all on function private.income_floor() from public, anon, authenticated;

-- A money field as the PREPHUB calculator reads it. Anything it would not count is 0.
create or replace function private.money_in(v text) returns numeric language sql immutable set search_path to '' as $f$
 select coalesce(case when regexp_replace(v,'[$,[:space:]]','','g') ~ '^[0-9]{1,7}([.][0-9]+)?$' then regexp_replace(v,'[$,[:space:]]','','g')::numeric end, 0) $f$;
revoke all on function private.money_in(text) from public, anon, authenticated;

-- Yearly income for everyone in the PREPHUB income step. Same math as personIncome in prephub/workbook.js.
create or replace function private.workbook_income(p_content jsonb) returns numeric language sql immutable set search_path to '' as $f$
 select coalesce(sum(case p->>'type'
   when 'self' then private.money_in(p#>>'{fields,profit}')
   when 'other' then private.money_in(p#>>'{fields,other}')*12
   else case when p->>'pay'='salary' then private.money_in(p#>>'{fields,gross}')*case p#>>'{fields,frequency}' when 'weekly' then 52 when 'biweekly' then 26 when 'semimonthly' then 24 when 'monthly' then 12 else 0 end
     else private.money_in(p#>>'{fields,rate}')*least(168,private.money_in(p#>>'{fields,hours}'))*52 end end),0)
 from jsonb_array_elements(case when jsonb_typeof(p_content#>'{household_income,people}')='array' then p_content#>'{household_income,people}' else '[]'::jsonb end) p $f$;
revoke all on function private.workbook_income(jsonb) from public, anon, authenticated;

-- What this household makes: the finished PREPHUB income step first, then what they told the website, then what the Manager wrote down.
create or replace function private.lead_income(l public.prephub_leads) returns numeric language sql stable security definer set search_path to '' as $f$
 select coalesce(
  (select nullif(private.workbook_income(w.content),0) from public.prephub_credit_workbooks w where w.lead_id=l.id
    and exists (select 1 from public.preparation_tasks t where t.lead_id=l.id and t.task_key='dti' and t.completed)),
  nullif(l.household_income,0)::numeric,
  (select a.income from private.program_lane_answers a where a.lead_id=l.id)) $f$;
revoke all on function private.lead_income(public.prephub_leads) from public, anon, authenticated;

create or replace function private.under_income(l public.prephub_leads) returns boolean language sql stable security definer set search_path to '' as $f$
 select coalesce(private.lead_income(l) < private.income_floor(), lower(coalesce(l.assessment->>'income_70k_plus','')) in ('no','false')) $f$;
revoke all on function private.under_income(public.prephub_leads) from public, anon, authenticated;

-- MortgageLeve, Income review: 600+ credit and under the mark, at any match score. It used to skip everyone at 100% and everyone under 640.
create or replace function private.under_70k(l public.prephub_leads) returns boolean language sql stable set search_path to '' as $f$
 select coalesce(l.credit_score, nullif(regexp_replace(coalesce(l.assessment->>'credit_score',''),'[^0-9.]','','g'),'')::numeric, 0) >= 600 and private.under_income(l) $f$;

do $m$
declare d text;
 -- Every piece must be there exactly once, or the whole migration stops and nothing changes.
 r text[] := array[
  'private.ml_people()', 'case when eff >= 100 then ''d'' when low then ''i''', 'case when low and app <> ''Submitted'' then ''i'' when eff >= 100 then ''d'' when low then ''i''',
  'private.event_can_book(uuid)', 'private.under_70k(l)', 'private.under_income(l)',
  'private.initialize_lead_operations()', 'when new.household_income < 60000', 'when new.household_income < private.income_floor()',
  'private.program_lanes(uuid,boolean)', 'coalesce(nullif(r.household_income,0)::numeric,r.w_income) inc,', '(select private.lead_income(x) from public.prephub_leads x where x.id=r.id) inc,',
  'private.program_lanes(uuid,boolean)', 'case when inc<60000 and not inc_done then ''income'' end', 'case when inc<private.income_floor() then ''income'' end',
  'public.dpa_match_buyer(text,text,text,integer,numeric,numeric,integer,boolean,boolean,boolean)', 'ok := p_score>=600 and coalesce(p_work,false)', 'ok := p_score>=600 and p_income>=private.income_floor() and coalesce(p_work,false)',
  'public.doug_ready_calendar(uuid,text,timestamptz)', '  if p_action = ''book'' and (booking.id is null or', '  if exists (select 1 from public.prephub_leads l where l.id = p_lead and private.under_income(l))
    and (booking.id is null or (booking.completed_at is null and (booking.slot < now() - interval ''1 hour'' or private.call_closed(booking.id, booking.slot)))) then
    return jsonb_build_object(''error'', ''Your next step is PREPHUB. Add your full household income in Step 2 to open this calendar.'');
  end if;
  if p_action = ''book'' and (booking.id is null or',
  'public.doug_booking_guest(text,text,timestamptz,text)', '  if p_action = ''book'' and booking.id is null then', '  if booking.id is null and exists (select 1 from public.prephub_leads l where l.id = target and private.under_income(l)) then
    return jsonb_build_object(''error'',''Your next step is PREPHUB. Add your full household income in Step 2 to open this calendar.'');
  end if;
  if p_action = ''book'' and booking.id is null then',
  'public.prephub_enqueue_released_score_email()', 'and now()>=coalesce(application.updated_at,', 'and not coalesce((select private.under_income(h) from public.prephub_leads h where h.id=l.id),false)
      and now()>=coalesce(application.updated_at,'];
begin
 for i in 1..array_length(r,1) by 3 loop
  d := pg_get_functiondef(r[i]::regprocedure);
  if (length(d)-length(replace(d,r[i+1],'')))/length(r[i+1]) <> 1 then raise exception '% did not match, nothing was changed', r[i]; end if;
  execute replace(d,r[i+1],r[i+2]);
 end loop;
 -- Emails and texts that ask for a call or an application wait, the same way they wait for savings.
 d := rtrim(pg_get_viewdef('private.prephub_dpa_journey_steps'::regclass), E'; \n');
 if d ilike '%under_income%' then raise exception 'already applied'; end if;
 execute 'create or replace view private.prephub_dpa_journey_steps as select q.* from ('||d||') q where q.step in (''ready'',''application_submitted'') or q.step like ''check_in_%'' or not coalesce((select private.under_income(l) from public.prephub_leads l where l.id = q.lead_id), false)';
end $m$;
