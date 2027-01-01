-- Doug can run a pre-approval letter test on himself, start to finish. Only a client marked as a letter test, only his own email and phones, only for 3 hours after signup.
create function private.owner_letter_test(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $f$
  select exists (select 1 from public.prephub_leads l where l.id = p_lead and l.assessment->>'letter_test' = 'true' and l.created_at > now() - interval '3 hours'
    and right(regexp_replace(l.phone,'\D','','g'),10) in ('6892828783','3055189384') and lower(btrim(l.email)) ~ '^drtglobal([+][a-z0-9._-]+)?@gmail[.]com$');
$f$;
revoke all on function private.owner_letter_test(uuid) from public, anon, authenticated;
do $do$
declare d text := pg_get_functiondef('private.home_state()'::regprocedure); n text;
begin
  n := replace(d, 'and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id)', 'and (private.owner_letter_test(l.id) or not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id))');
  if n = d then raise exception 'home_state changed, review first'; end if;
  execute n;
end $do$;
