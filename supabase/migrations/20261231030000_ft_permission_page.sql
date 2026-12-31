-- fthomebuyers.com shows the same permission line as the DPA homepage. Record the site they were really on.
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.prephub_capture_marketing_consent()'::regprocedure);
  n := replace(d, $a$else 'https://www.dpahelpcenter.com/' end,$a$, $b$when new.assessment->>'site'='fthomebuyers.com' then 'https://fthomebuyers.com/' else 'https://www.dpahelpcenter.com/' end,$b$);
  if n = d then raise exception 'marketing permission page: text not found'; end if;
  execute n;
  d := pg_get_functiondef('private.dpa_save_permissions(public.prephub_leads)'::regprocedure);
  n := replace(d, $a$coalesce(substring(m->>'source' from 'dpahelpcenter[.]com(/.*)$'),'/')$a$, $b$case when a->>'site'='fthomebuyers.com' then 'fthomebuyers.com/' else coalesce(substring(m->>'source' from 'dpahelpcenter[.]com(/.*)$'),'/') end$b$);
  if n = d then raise exception 'email permission page: text not found'; end if;
  d := n;
  n := replace(d, $a$if not booking then pg := '/'; end if;$a$, $b$if not booking then pg := case when a->>'site'='fthomebuyers.com' then 'fthomebuyers.com/' else '/' end; end if;$b$);
  if n = d then raise exception 'call and text permission page: text not found'; end if;
  execute n;
end $do$;
