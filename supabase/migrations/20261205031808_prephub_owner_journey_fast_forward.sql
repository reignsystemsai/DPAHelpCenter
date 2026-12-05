create table private.prephub_owner_journey_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  requested_at timestamptz not null default now(),
  starts_at timestamptz,
  stopped_at timestamptz
);
create table private.prephub_owner_journey_leads (
  run_id uuid not null references private.prephub_owner_journey_runs(id),
  persona text not null check (persona in ('mover','stuck')),
  lead_id uuid not null unique references public.prephub_leads(id),
  primary key(run_id,persona)
);
alter table private.prephub_owner_journey_runs enable row level security;
alter table private.prephub_owner_journey_leads enable row level security;
revoke all on private.prephub_owner_journey_runs,private.prephub_owner_journey_leads from public,anon,authenticated;

create function public.prephub_register_owner_journey(p_owner uuid,p_mover uuid,p_stuck uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare run uuid;
begin
  if not exists(select from public.manager_members m where m.user_id=p_owner and m.active and m.role='owner')
    or p_mover is null or p_stuck is null or p_mover=p_stuck then
    raise exception 'Two distinct owner test fixtures are required';
  end if;

  -- The registration identifies two exact owner fixtures. Nothing is queued here.
  if exists (
    select from (values
      (p_mover,'+16892828783','FL',100),
      (p_stuck,'+13055189384','GA',75)
    ) expected(id,phone,state,score)
    left join public.prephub_autopilot_snapshot l on l.id=expected.id
    where l.id is null or private.prephub_e164(l.phone) is distinct from expected.phone
      or l.nurture_state is distinct from expected.state or l.current_readiness_score is distinct from expected.score
      or l.archived_at is not null or l.deleted_at is not null or l.purging_at is not null
      or not coalesce(private.prephub_owner_test_lead(l.id,'email'),false)
      or not coalesce(private.prephub_owner_test_lead(l.id,'sms'),false)
      or not coalesce(private.prephub_sms_can_send(l.id,expected.phone),false)
  ) then
    raise exception 'Owner test fixtures do not match the approved numbers, stages, and contact permissions';
  end if;

  insert into private.prephub_owner_journey_runs(owner_id) values(p_owner) returning id into run;
  insert into private.prephub_owner_journey_leads(run_id,persona,lead_id)
    values (run,'mover',p_mover),(run,'stuck',p_stuck);
  return run;
end;
$$;

revoke all on function public.prephub_register_owner_journey(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.prephub_register_owner_journey(uuid,uuid,uuid) to service_role;
