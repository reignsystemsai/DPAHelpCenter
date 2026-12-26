-- The weekly "Pick up your PREPHUB plan" email also makes room for the tax emails.
do $do$
declare d text := rtrim(btrim(pg_get_viewdef('private.prephub_weekly_75_state'::regclass)), ';'); n text;
begin
  n := replace(d, $a$(j.step_key ~~ 'income-%'::text)$a$, $b$(j.step_key ~ '^(income|taxes)-'::text)$b$);
  if n=d then raise exception 'weekly view changed'; end if;
  execute 'create or replace view private.prephub_weekly_75_state with (security_invoker=true) as ' || n;
end $do$;
