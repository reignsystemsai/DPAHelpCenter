-- Finished the application, no call booked: the reminder text and Daisy's call both go out the next day.
-- Texts go 11 AM to 5 PM and her calls 6 to 7:45 PM Eastern, so the clock on this step starts 9 hours sooner.
-- That way someone who finishes late at night still gets both the next day. The email stays on day 4.
do $do$
declare d text := pg_get_functiondef('private.home_ladder()'::regprocedure); was text := '(3,2,''book3'',''client'',''call'',48)'; r record;
begin
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'home_ladder changed'; end if;
  execute replace(d, was, '(3,2,''book3'',''client'',''call'',26)');
  d := pg_get_functiondef('private.home_due()'::regprocedure);
  for r in select * from (values ('g.who, g.channel, g.hrs, min(g.hrs) over (partition by l.lead_id, l.step) first_hrs',
    'g.who, g.channel, g.hrs - 9 * (l.step = 3)::integer hrs, min(g.hrs - 9 * (l.step = 3)::integer) over (partition by l.lead_id, l.step) first_hrs')) v(was, now_is) loop
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'home_due changed'; end if; d := replace(d, r.was, r.now_is);
  end loop;
  execute d;
end $do$;
-- The time they already picked, said the way the emails and Daisy say it.
create or replace function public.dpa_booked_call(p_lead uuid) returns text language sql stable security definer set search_path to '' as $$
  select private.application_status(p_lead)->>'booked' $$;
revoke all on function public.dpa_booked_call(uuid) from public, anon, authenticated;
grant execute on function public.dpa_booked_call(uuid) to service_role;
