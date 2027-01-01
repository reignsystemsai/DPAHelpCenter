-- One score everywhere. The website and PREPHUB count five parts at 20 points each; older clients were saved on four parts at 25,
-- and the saved score never followed the page. The Manager and the emails read the saved one.

-- The score from what they told us, the same five rules as the website.
create or replace function private.prephub_answer_score(l public.prephub_leads) returns integer language sql stable set search_path to '' as $$
 select 20*(
  (coalesce(l.credit_score,0)>=640)::int
  +(coalesce(l.household_income,0)>=70000)::int
  +(lower(coalesce(l.assessment->>'job_history_2yrs','')) in ('yes','true') or coalesce(l.employment_history,'') ~* '^(employed|self_employed|school|military|retire|yes)|switched|college|graduat')::int
  +(lower(coalesce(l.assessment->>'tax_returns_2yrs','')) in ('yes','true') or coalesce(l.tax_return_history,'')='filed_2_years')::int
  +(coalesce(l.assessment->>'savings_range','')<>'' and coalesce(case when l.assessment->>'savings_amount' ~ '^[0-9]+(\.[0-9]+)?$' then (l.assessment->>'savings_amount')::numeric end,
     nullif(regexp_replace(split_part(l.assessment->>'savings_range','-',1),'[^0-9]','','g'),'')::numeric,0)>=round(coalesce(l.home_price,0)*0.01+1000))::int) $$;
revoke all on function private.prephub_answer_score(public.prephub_leads) from public,anon,authenticated;

-- From now on the saved score follows the page each time PREPHUB saves. Someone already at 100% keeps it until they've been asked about savings.
create or replace function private.prephub_sections_count()
returns trigger language plpgsql security definer set search_path to '' as $$
declare r jsonb := new.content#>'{credit_inputs,prepHubReadiness}'; page integer;
begin
  if r is null or (tg_op = 'UPDATE' and r is not distinct from old.content#>'{credit_inputs,prepHubReadiness}') then return new; end if;
  update public.preparation_tasks t set completed = true, completed_at = now()
  from (values ('credit', 'credit'), ('dti', 'income'), ('job', 'employment'), ('taxes', 'taxes')) k(task, section)
  where t.lead_id = new.lead_id and t.task_key = k.task and not t.completed
    and r#>>array['sections', k.section] = '25' and r#>>array['assessed', k.section] = 'true';
  if r->>'scale'='5' and r->>'settled'='true' and r->>'total' in ('0','20','40','60','80','100') then
    page := (r->>'total')::integer;
    update public.prephub_leads l set current_readiness_score = page
    where l.id = new.lead_id and l.current_readiness_score <> page
      and (l.current_readiness_score < 100 or r->>'savingsAsked' = 'true');
  end if;
  return new;
exception when others then
  raise warning 'PREPHUB section not counted for %: %', new.lead_id, sqlerrm; -- never block the client's save
  return new;
end $$;
revoke all on function private.prephub_sections_count() from public, anon, authenticated;

alter table public.preparation_tasks alter column score_value set default 20;

-- The one-time move to five parts. Nobody at 100% changes. Triggers are off for just this step, so no email, text, call or alert goes out.
-- The scores as they were, so this can be put back.
create table private.prephub_scores_before_five as select id, current_readiness_score, initial_readiness_score, now() saved_at from public.prephub_leads;
alter table private.prephub_scores_before_five enable row level security;
revoke all on private.prephub_scores_before_five from public,anon,authenticated;
alter table public.preparation_tasks disable trigger user;
alter table public.prephub_leads disable trigger user;
update public.preparation_tasks set score_value=20 where score_value=25;
update public.prephub_leads l set current_readiness_score=private.prephub_answer_score(l), initial_readiness_score=private.prephub_answer_score(l)
 where l.current_readiness_score<100 and l.current_readiness_score%20<>0;
alter table public.prephub_leads enable trigger user;
alter table public.preparation_tasks enable trigger user;
