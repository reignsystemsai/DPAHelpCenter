-- Program Tracks shows who gave permission to pull credit. The application has required that box since Dec 28, 2026, 17:41 UTC, so anyone submitted after the release has it on file.
do $m$ declare d text := pg_get_functiondef('private.program_lanes(uuid,boolean)'::regprocedure); a text := $a$ 'last_call',($a$; begin
 if (length(d)-length(replace(d,a,'')))/length(a) <> 1 then raise exception 'program_lanes did not match'; end if;
 execute replace(d,a,$b$ 'credit_ok',exists(select 1 from public.prephub_applications q where q.lead_id=b.id and q.submitted_at>='2026-12-28 18:00:00+00'),
 'last_call',($b$);
end $m$;
