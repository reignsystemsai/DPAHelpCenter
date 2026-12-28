-- PREPHUB Steps 5 and 6: one set of rules for a client's documents, savings and fees.
-- PREPHUB, the DPA Manager and MortgageLeve all read private.prephub_file, so they always agree.
alter table public.prephub_documents drop constraint prephub_documents_category_check;
alter table public.prephub_documents add constraint prephub_documents_category_check
  check (category in ('identity','pay','w2','tax','bank','contract','business','benefit','other','deposit','gift'));

create table private.prephub_credit_pulls (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  pulled_at timestamptz not null default now(),
  pulled_by text not null
);
revoke all on private.prephub_credit_pulls from public, anon, authenticated;

-- The two returns a lender needs today, the same rule the website uses: through April 15 last year's return is not expected yet.
create function private.prephub_tax_year(p_now timestamptz default now()) returns int
language sql stable set search_path to '' as $$
  select extract(year from d)::int - case when (extract(month from d), extract(day from d)) > (4, 15) then 1 else 2 end
  from (select p_now at time zone 'America/New_York' d) x $$;

create function private.prephub_file(p_lead uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
with lead as (select l.id, l.current_readiness_score score from public.prephub_leads l where l.id = p_lead),
docs as (select d.person_id, d.category, d.slot_id, d.saved_at,
    case when d.slot_id ~ ':\d{1,2}$' then substring(d.slot_id from ':(\d{1,2})$')::int else 1 end n
  from public.prephub_documents d where d.lead_id = p_lead and d.state = 'saved'),
people as (
  select (p->>'id')::uuid id, coalesce(p->>'mode', 'w2') = 'self' own_boss, coalesce((p->>'taxYear')::int, private.prephub_tax_year()) ty,
    case p->>'frequency' when 'weekly' then 5 when 'semimonthly' then 2 when 'monthly' then 1 else 3 end stubs
  from public.prephub_document_workspaces w cross join lateral jsonb_array_elements(w.content->'people') p where w.lead_id = p_lead
  union all
  select null, false, private.prephub_tax_year(), 3 where not exists (select 1 from public.prephub_document_workspaces w where w.lead_id = p_lead)),
per as (select p.*, k.k,
    count(distinct d.slot_id) filter (where d.category = case k.k when 'id' then 'identity' when 'pay' then 'pay' when 'w2' then 'w2' when 'bank' then 'bank' end) slots,
    max(d.saved_at) filter (where d.category = case k.k when 'id' then 'identity' when 'pay' then 'pay' when 'w2' then 'w2' when 'bank' then 'bank' when 't1' then 'tax' when 't2' then 'tax' end) last_at,
    bool_or(d.category = 'tax' and p.ty - d.n + 1 = private.prephub_tax_year() - case k.k when 't2' then 1 else 0 end) has_year
  from people p cross join (values ('id'),('pay'),('w2'),('t1'),('t2'),('bank')) k(k) left join docs d on d.person_id = p.id
  group by p.id, p.own_boss, p.ty, p.stubs, k.k),
-- Pay stubs go stale after 30 days and bank statements after 60, so the item opens again.
judged as (select k, last_at, own_boss and k in ('pay','w2') skip,
    case k when 'id' then slots >= 1 when 'pay' then slots >= stubs when 'w2' then slots >= 2 when 'bank' then slots >= 2 else coalesce(has_year, false) end present,
    coalesce(case k when 'pay' then last_at < now() - interval '30 days' when 'bank' then last_at < now() - interval '60 days' end, false) old
  from per),
papers as (select k, bool_and(skip) skip, bool_and(skip or (present and not old)) done, bool_or(not skip and present and old) stale, max(last_at) at from judged group by k),
work as (select w.content#>'{credit_inputs,fileChecks}' c from public.prephub_credit_workbooks w where w.lead_id = p_lead),
fee as (select k, coalesce((select c->k->>'at' from work), '') at from unnest(array['escrow','appraisal','inspection','cushion']) k),
src as (select coalesce((select c->'escrow'->>'src' from work), '') v),
items as (
  select 1 o, 5 step, 'id' k, 'Photo ID' label, done, stale, at, '' note, skip from papers where k = 'id'
  union all select 2, 5, 'rep', 'Credit report', p.at is not null or r.at is not null, false, greatest(p.at, r.at), case when p.at is not null then 'Pulled by ' || p.by when r.at is not null then 'Uploaded' else '' end, false
    from (select max(pulled_at) at, max(pulled_by) by from private.prephub_credit_pulls where lead_id = p_lead) p, (select max(created_at) at from public.prephub_credit_reports where lead_id = p_lead) r
  union all select 3, 5, 'pay', 'Pay stubs', done, stale, at, case when stale then 'Over 30 days old' else '' end, skip from papers where k = 'pay'
  union all select 4, 5, 'w2', 'W-2s', done, stale, at, '', skip from papers where k = 'w2'
  union all select 5, 5, 't1', private.prephub_tax_year() || ' tax return', done, stale, at, '', skip from papers where k = 't1'
  union all select 6, 5, 't2', (private.prephub_tax_year() - 1) || ' tax return', done, stale, at, '', skip from papers where k = 't2'
  union all select 7, 5, 'bank', 'Bank statements', done, stale, at, case when stale then 'Over 60 days old' else '' end, skip from papers where k = 'bank'
  union all select 8 + array_position(array['escrow','','appraisal','inspection','cushion'], k), 6, k, case k when 'escrow' then 'Escrow deposit' when 'appraisal' then 'Appraisal money' when 'inspection' then 'Home inspection money' else 'Extra cushion' end,
    at <> '', false, case when at ~ '^\d{4}-\d\d-\d\dT' then at::timestamptz end, case when at <> '' then 'Client checked' else '' end, false from fee
  -- Their own money: a deposit statement, or the bank statements already in Step 5. A gift: all three gift papers.
  union all select 10, 6, 'proof', 'Deposit proof', x.ok, false, x.at, case when x.ok then case when src.v = 'gift' then 'Gift papers' else 'Bank statement' end when src.v = 'gift' then x.n || ' of 3 gift papers' else '' end, false
    from src, lateral (select count(distinct d.n) filter (where d.category = 'gift' and d.n <= 3) n, max(d.saved_at) at,
      case src.v when 'gift' then count(distinct d.n) filter (where d.category = 'gift' and d.n <= 3) = 3
        when 'mine' then count(*) filter (where d.category = 'deposit') > 0 or (select done from papers where k = 'bank') else false end ok
      from docs d where d.category in ('deposit','gift') or (src.v = 'mine' and d.category = 'bank')) x),
kept as (select * from items where not skip)
select jsonb_build_object('score', lead.score, 'done', count(*) filter (where kept.done), 'total', count(*),
  'complete', lead.score >= 100 and bool_and(kept.done), 'gift', (select v = 'gift' from src),
  'items', jsonb_agg(jsonb_build_object('k', kept.k, 'step', kept.step, 'label', kept.label, 'done', kept.done, 'stale', kept.stale, 'at', case when kept.done or kept.stale then kept.at end, 'note', kept.note) order by kept.o))
from lead cross join kept group by lead.score $$;
revoke all on function private.prephub_file(uuid), private.prephub_tax_year(timestamptz) from public, anon, authenticated;

-- The signed-in client's own file.
create function public.prephub_my_file(p_lead text default null) returns jsonb
language sql stable security definer set search_path to '' as $$
  select private.prephub_file(l.id) from public.prephub_leads l
  where l.user_id = (select auth.uid()) and (p_lead is null or l.lead_id = p_lead) order by l.created_at desc limit 1 $$;
revoke all on function public.prephub_my_file(text) from public, anon;
grant execute on function public.prephub_my_file(text) to authenticated;

-- The Manager: everyone at 100%, and anyone who already sent something in.
create function public.manager_prephub_files() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_object_agg(l.id, private.prephub_file(l.id)) from public.prephub_leads l left join public.lead_operations o on o.lead_id = l.id
    where o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and (l.current_readiness_score >= 100 or exists (select 1 from public.prephub_documents d where d.lead_id = l.id and d.state = 'saved'))), '{}'::jsonb);
end $$;
create function public.manager_credit_pulled(p_lead uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  if p_on then insert into private.prephub_credit_pulls (lead_id, pulled_by) values (p_lead, 'Doug') on conflict do nothing;
  else delete from private.prephub_credit_pulls where lead_id = p_lead; end if;
  return private.prephub_file(p_lead);
end $$;
revoke all on function public.manager_prephub_files(), public.manager_credit_pulled(uuid, boolean) from public, anon;
grant execute on function public.manager_prephub_files(), public.manager_credit_pulled(uuid, boolean) to authenticated;

-- MortgageLeve: the loan officer works the file. Only MortgageLeve's own session, and only its own clients.
create function private.ml_session(p_token text) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.ws_sessions s where s.token_hash = encode(sha256(convert_to(coalesce(p_token,''),'UTF8')),'hex') and s.expires_at > now() and s.workspace_id = private.ml_ws()) $$;
revoke all on function private.ml_session(text) from public, anon, authenticated;
create function public.ml_files(p_token text) returns jsonb
language sql stable security definer set search_path to '' as $$
  select case when private.ml_session(p_token) then coalesce((select jsonb_object_agg(c.ws_lead_id, private.prephub_file(c.lead_id)) from private.ml_clients c where not c.with_credit_team and c.ws_lead_id is not null), '{}'::jsonb) end $$;
create function public.ml_credit_pulled(p_token text, p_client uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare lead uuid;
begin
  if not private.ml_session(p_token) then return null; end if;
  select c.lead_id into lead from private.ml_clients c where c.ws_lead_id = p_client and not c.with_credit_team;
  if lead is null then raise exception 'That client is not in MortgageLeve.'; end if;
  if p_on then insert into private.prephub_credit_pulls (lead_id, pulled_by) values (lead, 'loan officer') on conflict do nothing;
  else delete from private.prephub_credit_pulls where lead_id = lead; end if;
  return private.prephub_file(lead);
end $$;
revoke all on function public.ml_files(text), public.ml_credit_pulled(text, uuid, boolean) from public;
grant execute on function public.ml_files(text), public.ml_credit_pulled(text, uuid, boolean) to anon, authenticated;

-- MortgageLeve's Documents button: every saved document shows by itself. Clients no longer have to press Send first.
do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('public.ft_loan_papers(text)'::regprocedure);
  n := replace(d, 's.at, array_position(', 'coalesce(s.at, d.saved_at), array_position(');
  n := regexp_replace(n, 'from \(select q\.user_id, i id, max\(q\.sent_at\) at from public\.prephub_document_packets q cross join unnest\(q\.document_ids\) i where q\.state = ''sent'' and q\.recipient = ''[^'']+'' group by 1, 2\) s\s+join public\.prephub_documents d on d\.id = s\.id and d\.user_id = s\.user_id and d\.state = ''saved''',
    $x$from (select * from public.prephub_documents z where z.state = 'saved') d left join (select q.user_id, i id, max(q.sent_at) at from public.prephub_document_packets q cross join unnest(q.document_ids) i where q.state = 'sent' group by 1, 2) s on s.id = d.id and s.user_id = d.user_id$x$);
  n := replace(n, '''bank'',''business'',''benefit'',''other'']', '''bank'',''deposit'',''gift'',''business'',''benefit'',''other'']');
  n := replace(n, 'when ''benefit'' then ''Benefit letter''', 'when ''benefit'' then ''Benefit letter'' when ''deposit'' then ''Deposit statement'' when ''gift'' then ''Gift paper''');
  n := replace(n, 'when d.category = ''business'' then b.l', 'when d.category in (''business'',''deposit'',''gift'') then b.l');
  if n = d or position('left join (select q.user_id' in n) = 0 or position('Gift paper' in n) = 0 or position('coalesce(s.at' in n) = 0 or position('''deposit'',''gift'')' in n) = 0 then raise exception 'ft_loan_papers: text not found'; end if;
  execute n;
  -- The Manager's change check also watches savings check-offs and credit reports.
  d := pg_get_functiondef('public.manager_change_stamp()'::regprocedure);
  n := replace(d, 'union all select ''daisy_crm_actions''', 'union all select ''prephub_credit_workbooks'' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.prephub_credit_workbooks x
      union all select ''prephub_credit_reports'' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.prephub_credit_reports x
      union all select ''prephub_credit_pulls'' as t, count(*) as n, max(x.xmin::text::bigint) as v from private.prephub_credit_pulls x
      union all select ''daisy_crm_actions''');
  if n = d then raise exception 'manager_change_stamp: text not found'; end if;
  execute n;
end $mig$;

-- One alert, once per client, when everything is in. A problem here never blocks a client's save.
create function private.prephub_file_done() returns trigger
language plpgsql security definer set search_path to '' as $$
declare lead uuid := case when tg_table_name = 'prephub_leads' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'lead_id')::uuid end; msg text;
begin
  if exists (select 1 from public.prephub_audit_outbox o where o.event_key = 'file:' || lead) then return new; end if;
  if (private.prephub_file(lead)->>'complete')::boolean is not true then return new; end if;
  msg := private.prephub_hot_lead_content(lead, '100% DPA Ready + Documents & Fees. File ready for review.', 'Your file is complete. Ready to go over your next step?');
  if msg is null then return new; end if;
  insert into public.prephub_audit_outbox (event_key, lead_id, channel, purpose, subject, content)
    select 'file:' || lead, lead, c, 'submitted', 'File complete: ready for your review', msg from unnest(array['email','sms']) c on conflict (event_key, channel) do nothing;
  return new;
exception when others then raise warning 'File check skipped for %: %', lead, sqlerrm; return new;
end $$;
revoke all on function private.prephub_file_done() from public, anon, authenticated;
create trigger prephub_file_done after insert or update of state on public.prephub_documents for each row when (new.state = 'saved') execute function private.prephub_file_done();
create trigger prephub_file_done after insert or update of content on public.prephub_credit_workbooks for each row execute function private.prephub_file_done();
create trigger prephub_file_done after insert on public.prephub_credit_reports for each row execute function private.prephub_file_done();
create trigger prephub_file_done after insert on private.prephub_credit_pulls for each row execute function private.prephub_file_done();
create trigger prephub_file_done after update of current_readiness_score on public.prephub_leads for each row when (new.current_readiness_score >= 100 and old.current_readiness_score < 100) execute function private.prephub_file_done();
