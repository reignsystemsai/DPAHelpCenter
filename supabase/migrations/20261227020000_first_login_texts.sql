-- The login texts name each person's own next step, so the sender needs to know it.
do $do$
declare d text := pg_get_functiondef('public.prephub_sms_claim()'::regprocedure); n text;
begin
  n := replace(d, $a$'kind',q.kind,'first_name',l.first_name,$a$, $b$'kind',q.kind,'next_section',l.next_section,'first_name',l.first_name,$b$);
  if n = d then raise exception 'text claim section not found'; end if;
  execute n;
end $do$;
