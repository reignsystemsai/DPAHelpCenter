alter table private.doug_worker_tickets drop constraint doug_worker_tickets_agent_operation_check;
alter table private.doug_worker_tickets add constraint doug_worker_tickets_agent_operation_check
  check (agent_operation is null or agent_operation in
    ('intake_audit','pilot_audit','launcher_audit','manychat_health','refresh_pilot_summary','github_build'));

create table private.doug_worker_github_builds (
  ticket_id uuid primary key references private.doug_worker_tickets(id),
  pr_number bigint not null unique check (pr_number > 0),
  base_sha text not null check (base_sha ~ '^[a-f0-9]{40}$'),
  head_sha text not null check (head_sha ~ '^[a-f0-9]{40}$'),
  merge_sha text check (merge_sha ~ '^[a-f0-9]{40}$'),
  created_at timestamptz not null default now()
);
alter table private.doug_worker_github_builds enable row level security;
revoke all on private.doug_worker_github_builds from public,anon,authenticated,service_role;

create function public.doug_render_agent_github_step(
  p_key text,p_id uuid,p_lease uuid,p_run bigint,p_step text,
  p_pr bigint default null,p_head_sha text default null,p_base_sha text default null,p_merge_sha text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  t private.doug_worker_tickets;
  build private.doug_worker_github_builds;
  a private.doug_approvals;
  next_state text;
  progress_text text;
  proof text;
begin
  if not private.doug_render_agent_key_ok(p_key) or not exists(
    select 1 from private.doug_worker_launcher_settings where singleton and enabled
  ) then return null; end if;

  select * into t from private.doug_worker_tickets
  where id=p_id and state='running' and lease=p_lease and lease_until>now() for update;
  if not found or not exists(select 1 from private.doug_worker_runs where id=p_run and ticket_id=p_id and result='running')
  then return null; end if;

  if p_step='checked' then
    if t.approval_id is not null or t.request <> 'Verify Helix GitHub branch and draft PR access'
      or p_pr is null or p_pr < 1 or p_head_sha is null or p_base_sha is null
      or p_head_sha !~ '^[a-f0-9]{40}$' or p_base_sha !~ '^[a-f0-9]{40}$' or p_head_sha=p_base_sha
    then return null; end if;
    insert into private.doug_worker_github_builds(ticket_id,pr_number,head_sha,base_sha)
    values(p_id,p_pr,p_head_sha,p_base_sha) returning * into build;
    next_state := 'completed';
    progress_text := 'Verified DPA write and check access. Draft PR #'||p_pr||' was opened and closed without a merge.';
  elsif p_step='prepared' then
    if t.approval_id is not null or p_pr is null or p_pr < 1 or p_head_sha is null or p_base_sha is null
      or p_head_sha !~ '^[a-f0-9]{40}$' or p_base_sha !~ '^[a-f0-9]{40}$' or p_head_sha=p_base_sha
    then return null; end if;
    insert into private.doug_worker_github_builds(ticket_id,pr_number,head_sha,base_sha)
    values(p_id,p_pr,p_head_sha,p_base_sha) returning * into build;

    t.approval_id := (public.doug_approval_create('launcher-'||t.lane,t.id::text,'release_business_feature',
      'Merge DPA PR #'||p_pr||' ('||left(p_head_sha,10)||')? https://github.com/reignsystemsai/DPAHelpCenter/pull/'||p_pr,'critical')->>'id')::uuid;
    next_state := 'awaiting_approval';
    progress_text := 'Review PR #'||p_pr||' in #319 before merging.';
  else
    if t.agent_operation is distinct from 'github_build' or t.approval_id is null then return null; end if;
    select * into a from private.doug_approvals
    where id=t.approval_id and worker='launcher-'||t.lane and task_key=t.id::text
      and action='release_business_feature' and decision='YES';
    if not found or not exists(
      select 1 from private.doug_approval_continuations where approval_id=a.id and completed_at is null
    ) then return null; end if;
    select * into build from private.doug_worker_github_builds where ticket_id=p_id;
    if not found then return null; end if;

    if p_step='resume' then
      return jsonb_build_object('pr',build.pr_number,'head_sha',build.head_sha,'base_sha',build.base_sha);
    elsif (p_pr,p_head_sha,p_base_sha) is distinct from (build.pr_number,build.head_sha,build.base_sha) then
      return null;
    elsif p_step='waiting' then
      if a.decided_at + interval '90 minutes' <= now() then
        next_state := 'blocked';
        progress_text := 'GitHub did not confirm the approved checks within 90 minutes.';
      else
        next_state := 'awaiting_approval';
        progress_text := 'YES received. GitHub checks are pending for PR #'||build.pr_number||'.';
      end if;
    elsif p_step='merged' and p_merge_sha ~ '^[a-f0-9]{40}$' then
      update private.doug_worker_github_builds set merge_sha=p_merge_sha where ticket_id=p_id;
      next_state := 'completed';
      progress_text := 'Approved PR #'||build.pr_number||' merged. Existing release pipeline handles deployment.';
    else return null;
    end if;
  end if;

  if next_state in ('completed','blocked') then
    update private.doug_approval_continuations set claimed_at=coalesce(claimed_at,now()),completed_at=now(),outcome=next_state
    where approval_id=t.approval_id and completed_at is null;
  end if;
  proof := jsonb_build_object('pr',build.pr_number,'head_sha',build.head_sha,'merge_sha',p_merge_sha)::text;
  update private.doug_worker_tickets set state=next_state,agent_operation=case when p_step='checked' then null else 'github_build' end,approval_id=t.approval_id,
    progress=progress_text,evidence=proof,lease=null,lease_until=null,updated_at=now() where id=p_id;
  update private.doug_worker_runs set result=next_state where id=p_run;
  return jsonb_build_object('status',next_state,'run_id',p_run,'ticket_id',p_id);
end;
$$;

revoke execute on function public.doug_render_agent_github_step(text,uuid,uuid,bigint,text,bigint,text,text,text) from public,anon,authenticated;
grant execute on function public.doug_render_agent_github_step(text,uuid,uuid,bigint,text,bigint,text,text,text) to service_role;
