-- Somebody who missed their call gets a week to pick a new time before they are archived. It was one day.
do $do$
declare d text; o text;
begin
  d := pg_get_functiondef('public.ws_new_to_not_engaged'::regproc); o := d;
  d := replace(d, 'b.starts_at > now() - interval ''1 day''', 'b.starts_at > now() - interval ''7 days''');
  if d = o then raise exception 'archive rule changed, stop'; end if;
  execute d;
end $do$;
