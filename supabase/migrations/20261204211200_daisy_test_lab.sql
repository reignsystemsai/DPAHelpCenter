create table public.daisy_lab_scenarios (
 key text primary key,
 category text not null check(category ~ '^[A-Q]$'),
 title text not null,
 profile jsonb not null,
 persona text not null,
 hidden_goal text not null,
 first_line text not null,
 expected text not null,
 enabled boolean not null default true,
 revision integer not null default 1
);
create table public.daisy_lab_runs (
 id uuid primary key default gen_random_uuid(),
 scope text not null,
 fingerprint text not null,
 provider_revision text not null,
 status text not null default 'queued' check(status in ('queued','running','passed','failed','informational')),
 requested_at timestamptz not null default now(),
 finished_at timestamptz,
 score numeric,
 guardrails_ok boolean,
 category_scores jsonb
);
create table public.daisy_lab_results (
 run_id uuid references public.daisy_lab_runs(id) on delete cascade,
 scenario_key text references public.daisy_lab_scenarios(key) on delete cascade,
 scenario jsonb not null,
 status text not null default 'queued' check(status in ('queued','running','completed','unknown')),
 score integer check(score between 0 and 100),
 guardrail_fail boolean,
 transcript jsonb,
 evidence_turn integer,
 issue text,
 suggested_fix text,
 started_at timestamptz,
 completed_at timestamptz,
 primary key (run_id,scenario_key)
);
create table private.daisy_lab_release_state (
 id boolean primary key default true check(id),
 provider_revision text not null default 'prephub-guidance-v1',
 change_at timestamptz not null default now()
);
insert into private.daisy_lab_release_state default values;
alter table private.daisy_lab_release_state enable row level security;
alter table public.daisy_lab_scenarios enable row level security;
alter table public.daisy_lab_runs enable row level security;
alter table public.daisy_lab_results enable row level security;
revoke all on public.daisy_lab_scenarios,public.daisy_lab_runs,public.daisy_lab_results from public,anon,authenticated;
grant select on public.daisy_lab_scenarios,public.daisy_lab_runs,public.daisy_lab_results to authenticated;
grant all on public.daisy_lab_scenarios,public.daisy_lab_runs,public.daisy_lab_results to service_role;
grant insert on public.daisy_lab_scenarios to authenticated;
grant update(title,profile,persona,hidden_goal,first_line,expected,enabled) on public.daisy_lab_scenarios to authenticated;
create policy daisy_lab_scenarios_read on public.daisy_lab_scenarios for select to authenticated using(private.is_manager());
create policy daisy_lab_runs_read on public.daisy_lab_runs for select to authenticated using(private.is_manager());
create policy daisy_lab_results_read on public.daisy_lab_results for select to authenticated using(private.is_manager());
create policy daisy_lab_owner_insert on public.daisy_lab_scenarios for insert to authenticated with check(
  exists(select from public.manager_members where user_id=(select auth.uid()) and active and role='owner'));
create policy daisy_lab_owner_update on public.daisy_lab_scenarios for update to authenticated using(
  exists(select from public.manager_members where user_id=(select auth.uid()) and active and role='owner'));

create function private.daisy_lab_fingerprint()
returns text language sql stable set search_path='' as $$
 select encode(extensions.digest(concat_ws('|',
  (select provider_revision from private.daisy_lab_release_state),
  (select string_agg(key||':'||version,',' order by key) from public.daisy_guidance_patches),
  (select string_agg(id::text||':'||version||':'||md5(content::text),',' order by id) from public.daisy_call_scripts
    where archived_at is null and deleted_at is null),
  (select md5(settings::text) from public.daisy_caller_settings where id),
  (select string_agg(key||':'||md5(to_jsonb(s)::text),',' order by key) from public.daisy_lab_scenarios s where enabled)),'sha256'),'hex');
$$;

create function public.daisy_lab_allows_calls(p_revision text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.daisy_lab_runs r join private.daisy_lab_release_state s on s.id
    where r.scope='full' and r.status='passed' and r.score>=90 and r.guardrails_ok
      and r.provider_revision=s.provider_revision and r.provider_revision=p_revision
      and r.finished_at>s.change_at and r.fingerprint=private.daisy_lab_fingerprint()
      and r.finished_at>now()-interval '27 hours'
      and not exists(select from public.daisy_lab_runs newer where newer.scope='full' and newer.requested_at>r.requested_at));
$$;

create function private.daisy_lab_release_trigger()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.calls_released and not public.daisy_lab_allows_calls((select provider_revision from private.daisy_lab_release_state where id))
    then raise exception 'Daisy Test Lab needs a full passing scorecard before real calls can be released'; end if;
  return new;
end;
$$;
create trigger daisy_lab_guard_release before update of calls_released on public.prephub_autopilot_settings
for each row when(new.calls_released is distinct from old.calls_released) execute function private.daisy_lab_release_trigger();

create function public.daisy_lab_queue(p_scope text)
returns uuid language plpgsql security definer set search_path='' as $$
declare run uuid; generation text; fingerprint text;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' and session_user not in ('postgres','supabase_admin')
    and not exists(select from public.manager_members where user_id=(select auth.uid()) and active and role='owner')
    then raise exception 'Daisy Lab owner permission required'; end if;
  if not pg_try_advisory_xact_lock(59209406) then return null; end if;
  select provider_revision into generation from private.daisy_lab_release_state where id;
  fingerprint:=private.daisy_lab_fingerprint();
  select id into run from public.daisy_lab_runs r where r.scope=p_scope and r.fingerprint=fingerprint
    and status in ('queued','running') order by requested_at desc limit 1;
  if found then return run; end if;
  insert into public.daisy_lab_runs(scope,fingerprint,provider_revision) values(p_scope,fingerprint,generation) returning id into run;
  insert into public.daisy_lab_results(run_id,scenario_key,scenario)
    select run,key,to_jsonb(s) from public.daisy_lab_scenarios s
    where enabled and (p_scope='full' or p_scope='category:'||category or p_scope='scenario:'||key);
  if not found then raise exception 'No scenarios selected'; end if;
  return run;
end;
$$;

create function public.daisy_lab_claim()
returns setof public.daisy_lab_results language sql set search_path='' as $$
  with next as (
    select r.run_id,r.scenario_key from public.daisy_lab_results r join public.daisy_lab_runs run on run.id=r.run_id
    where r.status='queued' and run.status in ('queued','running')
    order by case when run.scope='full' then 1 else 0 end, run.requested_at,r.scenario_key
    limit 4 for update of r skip locked
  ), marked as (
    update public.daisy_lab_runs run set status='running' where status='queued' and id in (select run_id from next)
  )
  update public.daisy_lab_results r set status='running',started_at=now()
  from next where r.run_id=next.run_id and r.scenario_key=next.scenario_key returning r.*;
$$;

create function public.daisy_lab_finalize()
returns integer language plpgsql security definer set search_path='' as $$
declare run record; suite_score numeric; categories jsonb; safe boolean; qualified boolean; count_runs int:=0;
begin
  update public.daisy_lab_results set status='unknown',issue='The test worker stopped before returning a score'
    where status='running' and started_at<now()-interval '10 minutes';
  for run in select r.* from public.daisy_lab_runs r where r.status='running'
    and not exists(select from public.daisy_lab_results j where j.run_id=r.id and j.status in ('queued','running'))
  loop
    select round(avg(coalesce(r.score,0)),2),coalesce(bool_and(r.guardrail_fail=false and r.status='completed'),false)
      into suite_score,safe from public.daisy_lab_results r where r.run_id=run.id;
    select jsonb_object_agg(category,jsonb_build_object('score',avg_score,'tests',tests)),
      count(*)=17 and bool_and(avg_score>=85 and tests>=20)
    into categories,qualified from (
      select scenario->>'category' category,round(avg(coalesce(r.score,0)),2) avg_score,count(*) tests
      from public.daisy_lab_results r where r.run_id=run.id group by scenario->>'category') totals;
    update public.daisy_lab_runs set status=case when run.scope<>'full' then 'informational'
      when safe and qualified and suite_score>=90 then 'passed' else 'failed' end,
      finished_at=now(),category_scores=categories,score=suite_score,guardrails_ok=safe where id=run.id;
    if run.scope='full' and not (safe and qualified and suite_score>=90) then
      perform private.prephub_audit_alert('daisy-lab-regression:'||run.id,null,'health','Daisy Test Lab found a release blocker',
        'Daisy’s full scorecard did not meet the release threshold. Real calls are blocked. Check the failing turns and category scores in Daisy Test Lab.');
    end if;
    count_runs:=count_runs+1;
  end loop;
  return count_runs;
end;
$$;

revoke all on function public.daisy_lab_allows_calls(text),public.daisy_lab_queue(text),public.daisy_lab_claim(),public.daisy_lab_finalize() from public,anon,authenticated;
grant execute on function public.daisy_lab_queue(text) to authenticated,service_role;
grant execute on function public.daisy_lab_allows_calls(text),public.daisy_lab_claim(),public.daisy_lab_finalize() to service_role;
