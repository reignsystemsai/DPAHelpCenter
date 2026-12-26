-- MortgageLeve, Income review: everybody with 640+ credit who makes under $70K, whatever else they are working on. Doug's least urgent people.
create function private.under_70k(l public.prephub_leads) returns boolean language sql stable set search_path to '' as $$
  select coalesce(l.current_readiness_score, 0) < 100 and coalesce(l.credit_score, nullif(regexp_replace(coalesce(l.assessment->>'credit_score', ''), '[^0-9.]', '', 'g'), '')::numeric, 0) >= 640
    and coalesce(l.household_income < 70000, lower(coalesce(l.assessment->>'income_70k_plus', '')) in ('no', 'false'));
$$;
revoke all on function private.under_70k(public.prephub_leads) from public, anon, authenticated;
do $do$
declare d text;
begin
  d := pg_get_functiondef('private.ml_people'::regproc);
  -- Archived people stay archived, and a call already set with the credit team happens first.
  d := replace(d, $a$from prephub_applications p where p.lead_id = l.id) app$a$, $b$from prephub_applications p where p.lead_id = l.id) app,
      private.under_70k(l) and not exists (select 1 from lead_operations o where o.lead_id = l.id and o.archived_at is not null)
        and not exists (select 1 from ws_bookings k where k.source_ref = l.id::text and k.status in ('booked','confirmed') and k.starts_at > now() and k.workspace_id is distinct from private.ml_ws()) low$b$);
  d := replace(d, $a$case when eff >= 100 then 'd' when tax_no then 't' else 'i' end$a$, $b$case when eff >= 100 then 'd' when low then 'i' when tax_no then 't' else 'i' end$b$);
  d := replace(d, $a$where eff >= 100 or (eff = 75$a$, $b$where eff >= 100 or low or (eff = 75$b$);
  if position('private.under_70k(l)' in d) = 0 or position('when low then' in d) = 0 or position('or low or' in d) = 0 then raise exception 'MortgageLeve list changed, stop'; end if;
  execute d;
  -- They are not asked to take a call slot the morning after PREPHUB Live.
  d := pg_get_functiondef('private.event_can_book'::regproc);
  d := replace(d, 'select not exists (select 1 from private.doug_live_bookings', 'select not exists (select 1 from public.prephub_leads l where l.id = p_lead and private.under_70k(l))
      and not exists (select 1 from private.doug_live_bookings');
  if position('under_70k' in d) = 0 then raise exception 'call rule changed, stop'; end if;
  execute d;
end $do$;
