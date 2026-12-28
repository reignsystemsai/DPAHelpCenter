-- "Lender Ready": the finish line after 100% DPA Ready plus documents and fees.
-- The file also reports when the client tapped Send my file. The alert still goes out by itself, so a missed tap never hides a finished file.
do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('private.prephub_file(uuid)'::regprocedure);
  n := replace(d, '''gift'', (select v = ''gift'' from src),', '''gift'', (select v = ''gift'' from src), ''sent'', (select nullif(c->''sent''->>''at'', '''') from work),');
  if n = d then raise exception 'prephub_file: text not found'; end if;
  -- The wire statement is its own paper: when it came in, and never a stand-in for deposit proof.
  d := n; n := replace(d, 'count(*) filter (where d.category = ''deposit'') > 0', 'count(*) filter (where d.category = ''deposit'' and d.n = 1) > 0');
  if n = d then raise exception 'prephub_file deposit: text not found'; end if;
  d := n; n := replace(d, '''sent'', (', '''wire'', (select max(x.saved_at) from docs x where x.category = ''deposit'' and x.n = 2), ''sent'', (');
  if n = d then raise exception 'prephub_file wire: text not found'; end if;
  -- 1099 clients using bank statements for income: 12 months instead of 2, and both income estimates for staff.
  d := n; n := replace(n, 'when ''monthly'' then 1 else 3 end stubs', 'when ''monthly'' then 1 else 3 end stubs, case when p->>''bankMonths'' = ''12'' then 12 else 2 end bm');
  n := replace(n, 'private.prephub_tax_year(), 3 where not exists', 'private.prephub_tax_year(), 3, 2 where not exists');
  n := replace(n, 'group by p.id, p.own_boss, p.ty, p.stubs, k.k', 'group by p.id, p.own_boss, p.ty, p.stubs, p.bm, k.k');
  n := replace(n, 'when ''bank'' then slots >= 2', 'when ''bank'' then slots >= bm');
  n := replace(n, 'case when stale then ''Over 60 days old'' else '''' end', 'case when stale then ''Over 60 days old'' when not done and exists (select 1 from people where bm = 12) then ''Needs 12 months'' else '''' end');
  n := replace(n, '''sent'', (', '''income'', (select jsonb_agg(jsonb_build_object(''name'', btrim(concat_ws('' '', i->''fields''->>''name'', i->''fields''->>''last-name'')), ''tax'', i->''self_result''->''tax'', ''bank'', i->''self_result''->''bank'', ''months'', i->''self_result''->''months'', ''use'', i->''self_result''->>''use'')) from public.prephub_credit_workbooks b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.content#>''{household_income,people}'') = ''array'' then b.content#>''{household_income,people}'' else ''[]''::jsonb end) i where b.lead_id = p_lead and i->>''type'' = ''self'' and i ? ''self_result''), ''sent'', (');
  if position('3, 2 where not exists' in n) = 0 or position('stubs, p.bm, k.k' in n) = 0 or position('slots >= bm' in n) = 0 or position('Needs 12 months' in n) = 0 or position('self_result' in n) = 0 or position('end bm' in n) = 0 then raise exception 'prephub_file 1099: text not found'; end if;
  execute n;
  d := pg_get_functiondef('private.prephub_file_done()'::regprocedure);
  n := replace(replace(d, '100% DPA Ready + Documents & Fees. File ready for review.', 'LENDER READY: 100% DPA Ready plus documents and fees.'), 'File complete: ready for your review', 'Lender Ready: file complete');
  if position('LENDER READY' in n) = 0 or position('Lender Ready: file complete' in n) = 0 then raise exception 'prephub_file_done: text not found'; end if;
  execute n;
end $mig$;
