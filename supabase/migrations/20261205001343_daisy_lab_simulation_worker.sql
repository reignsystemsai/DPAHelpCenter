alter table public.daisy_lab_results drop constraint daisy_lab_results_status_check;
alter table public.daisy_lab_results add constraint daisy_lab_results_status_check
  check (status in ('queued','running','awaiting_grade','grading','completed','unknown'));
alter table public.daisy_lab_results add column simulation_attempts integer not null default 0;

create or replace function public.daisy_lab_queue(p_scope text)
returns uuid language plpgsql security definer set search_path='' as $$
declare run uuid; generation text; run_fingerprint text;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' and session_user not in ('postgres','supabase_admin')
    and not exists(select from public.manager_members where user_id=(select auth.uid()) and active and role='owner')
    then raise exception 'Daisy Lab owner permission required'; end if;
  if not pg_try_advisory_xact_lock(59209406) then return null; end if;
  select provider_revision into generation from private.daisy_lab_release_state where id;
  run_fingerprint:=private.daisy_lab_fingerprint();
  select id into run from public.daisy_lab_runs r where r.scope=p_scope and r.fingerprint=run_fingerprint
    and status in ('queued','running') order by requested_at desc limit 1;
  if found then return run; end if;
  insert into public.daisy_lab_runs(scope,fingerprint,provider_revision) values(p_scope,run_fingerprint,generation) returning id into run;
  insert into public.daisy_lab_results(run_id,scenario_key,scenario)
    select run,key,scenario from (
      select s.key,s.category,to_jsonb(s) scenario,row_number() over(partition by s.category order by s.key) sample
      from public.daisy_lab_scenarios s where s.enabled
    ) s where p_scope='full' or (p_scope='smoke' and sample<=2) or p_scope='category:'||category or p_scope='scenario:'||key;
  if not found then raise exception 'No scenarios selected'; end if;
  return run;
end;
$$;

create function public.daisy_lab_claim_simulation(p_run uuid)
returns setof public.daisy_lab_results language plpgsql set search_path='' as $$
begin
  -- Serialize the brief claim transaction per run, never the model work.
  perform 1 from public.daisy_lab_runs where id=p_run and status in ('queued','running') for update;
  if not found then return; end if;
  update public.daisy_lab_runs set status='running' where id=p_run and status='queued';

  update public.daisy_lab_results set status='unknown',completed_at=now(),
    issue='The simulation was interrupted on three attempts'
    where run_id=p_run and status='running' and simulation_attempts>=3 and started_at<now()-interval '3 minutes';

  return query
  with next as (
    select r.scenario_key from public.daisy_lab_results r
    where r.run_id=p_run and (r.status='queued' or (r.status='running' and r.started_at<now()-interval '3 minutes'))
    order by r.scenario_key limit 4 for update skip locked
  )
  update public.daisy_lab_results r set status='running',started_at=now(),simulation_attempts=r.simulation_attempts+1
  from next where r.run_id=p_run and r.scenario_key=next.scenario_key returning r.*;
end;
$$;

revoke all on function public.daisy_lab_claim_simulation(uuid) from public,anon,authenticated;
grant execute on function public.daisy_lab_claim_simulation(uuid) to service_role;
