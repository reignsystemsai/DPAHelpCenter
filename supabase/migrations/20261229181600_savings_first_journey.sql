-- Someone at 100% with $0 saved, or $5,000 or more short, hears about savings right away and once a month.
-- Every step that asks them to book a call or start the application waits until they have it. Same math as savingsShort in dpa-readiness-templates.mjs.
create or replace function private.savings_hold(p_assessment jsonb) returns boolean language sql immutable set search_path to '' as $f$
 select coalesce(s.top = 0 and s.price * 0.01 + 1000 > 0 or s.price * 0.01 + 1000 - s.top >= 5000, false)
 from (select case p_assessment->>'savings_range' when '0' then 0 when '2500-5000' then 5000 when '5000-10000' then 10000 when '10000-15000' then 15000 when '15000-20000' then 20000
   when '20000-30000' then 30000 when '30000-50000' then 50000 when '50000+' then 1e12 end::numeric as top,
  case when p_assessment->>'home_price' ~ '^[0-9]+(\.[0-9]+)?$' then (p_assessment->>'home_price')::numeric else 0 end as price) s $f$;
revoke all on function private.savings_hold(jsonb) from public, anon, authenticated;
do $m$ declare d text := rtrim(pg_get_viewdef('private.prephub_dpa_journey_steps'::regclass), E'; \n'); begin
 if d ilike '%savings_hold%' then raise exception 'already applied'; end if;
 execute 'create or replace view private.prephub_dpa_journey_steps as select q.* from ('||d||') q where q.step in (''ready'',''application_submitted'') or q.step like ''check_in_%'' or not coalesce((select private.savings_hold(l.assessment) from public.prephub_leads l where l.id = q.lead_id), false)';
end $m$;
-- The "open your application" reminder waits for savings too.
do $m$ declare d text := pg_get_functiondef('public.prephub_enqueue_released_score_email()'::regprocedure); a text := 'and now()>=coalesce(application.updated_at,'; begin
 if (length(d)-length(replace(d,a,'')))/length(a) <> 1 then raise exception 'score email did not match'; end if;
 execute replace(d,a,'and not coalesce((select private.savings_hold(h.assessment) from public.prephub_leads h where h.id=l.id),false)
      '||a);
end $m$;
