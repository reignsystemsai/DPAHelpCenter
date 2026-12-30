-- A practice call moved someone to DPA ready on income alone while their tax plan had 1 of 3 payments made.
-- Outside of credit calls, income and taxes both have to be in place when both are on the call.
create or replace function private.prep_is_ready(p_score integer, p_topics text[], a jsonb) returns boolean language sql stable set search_path to '' as $$
  with f as (select coalesce(a->>'funds' in ('saved','gift') or a->>'funds' = 'dated' and a->>'funds_by' ~ '^\d{4}-\d{2}-\d{2}$' and (a->>'funds_by')::date <= timezone('America/New_York',now())::date + 90, false) ok,
      coalesce(a->>'income' in ('in_range','close'), false) income, coalesce(a->>'taxes' in ('filed','plan_on_track'), false) taxes)
  select coalesce('credit' = any(p_topics) and a->>'pay_down' = 'now', false) or coalesce(p_score, 0) >= 580 and f.ok
    and ('credit' = any(p_topics) or (f.income or f.taxes) and (f.income or not 'income' = any(p_topics)) and (f.taxes or not 'taxes' = any(p_topics))) from f $$;
