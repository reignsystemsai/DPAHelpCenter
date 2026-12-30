-- Income clients are MortgageLeve clients, not a referral.
do $$ declare f text := pg_get_functiondef('public.manager_tax_help()'::regprocedure); begin
  if position(', ''income'',''DTI Pro''' in f) = 0 then raise exception 'manager_tax_help changed'; end if;
  execute replace(f, ', ''income'',''DTI Pro''', '');
end $$;
