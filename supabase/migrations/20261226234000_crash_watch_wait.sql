-- A text can be lined up with an old due time, so "texts stopped" only counts after they sit for 15 minutes in a row.
do $do$
declare d text := pg_get_functiondef('private.crash_watch_tick()'::regprocedure); n text;
begin
  n := replace(d, $a$last_seen_at < now()-interval '15 minutes'$a$, $b$last_seen_at < now()-interval '6 minutes'$b$);
  if n=d then raise exception 'crash watch clear rule not found'; end if; d := n;
  n := replace(d, $a$for a in select c.* from private.crash_alerts c where c.cleared_at is null$a$,
    $b$for a in select c.* from private.crash_alerts c where c.cleared_at is null
      and (c.problem <> 'texts_not_running' or c.opened_at <= now()-interval '14 minutes')$b$);
  if n=d then raise exception 'crash watch text rule not found'; end if;
  execute n;
end $do$;
delete from private.crash_alerts where event_key='crash:texts_not_running:202612261238';
