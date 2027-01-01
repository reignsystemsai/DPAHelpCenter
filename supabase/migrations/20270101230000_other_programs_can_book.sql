-- Jan 1 2027: the specialist calendar opens for people at 100% in PREPHUB, and for people the matrix found 100% ready for another program.
create or replace function private.other_program_ready(l public.prephub_leads) returns boolean
 language sql immutable set search_path to ''
as $f$ select coalesce(l.assessment #>> '{program_match,now}' ~ '^[1-9][0-9]?$', false) $f$;
revoke all on function private.other_program_ready(public.prephub_leads) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.doug_ready_calendar(uuid,text,timestamptz)'::regprocedure);
  if d !~ 'other_program_ready' then
    n := replace(replace(d, 'and l.current_readiness_score >= 100', 'and (l.current_readiness_score >= 100 or private.other_program_ready(l))'),
      'where l.id = p_lead and private.under_income(l))', 'where l.id = p_lead and private.under_income(l) and not private.other_program_ready(l))');
    if (length(n) - length(replace(n, 'other_program_ready', ''))) / length('other_program_ready') <> 2 then raise exception 'Ready calendar changed, review first'; end if;
    execute n;
  end if;
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'doug_booking_guest';
  if d !~ 'other_program_ready' then
    n := replace(d, 'where l.id = target and private.under_income(l))', 'where l.id = target and private.under_income(l) and not private.other_program_ready(l))');
    if n = d then raise exception 'Booking guest changed, review first'; end if;
    execute n;
  end if;
end $do$;
