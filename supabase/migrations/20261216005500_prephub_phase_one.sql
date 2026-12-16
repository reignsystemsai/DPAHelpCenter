create table public.prephub_assignment_agents (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  phone text not null check (phone ~ '^\+1[2-9][0-9]{9}$'),
  email text not null check (length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  active boolean not null default true
);
create unique index prephub_assignment_agent_active_phone on public.prephub_assignment_agents(phone) where active;
alter table public.prephub_assignment_agents enable row level security;
revoke all on public.prephub_assignment_agents from public, anon, authenticated;
grant select, insert, update on public.prephub_assignment_agents to authenticated;
create policy prephub_assignment_agents_select on public.prephub_assignment_agents for select to authenticated
  using ((select private.is_manager()));
create policy prephub_assignment_agents_insert on public.prephub_assignment_agents for insert to authenticated
  with check ((select private.is_manager()));
create policy prephub_assignment_agents_update on public.prephub_assignment_agents for update to authenticated
  using ((select private.is_manager())) with check ((select private.is_manager()));

alter table public.lead_operations add column prephub_agent_id uuid references public.prephub_assignment_agents(id);
create index lead_operations_prephub_agent_idx on public.lead_operations(prephub_agent_id) where prephub_agent_id is not null;

create table private.prephub_assignment_outbox (
  id uuid primary key references public.lead_communications(id) on delete cascade,
  agent_id uuid not null references public.prephub_assignment_agents(id),
  phone text not null,
  body text not null,
  state text not null default 'queued' check (state in ('queued','sending','sent','failed','uncertain','canceled'))
);
alter table private.prephub_assignment_outbox enable row level security;
revoke all on private.prephub_assignment_outbox from public, anon, authenticated;

create function public.manager_prephub_assign(p_lead uuid,p_agent uuid,p_track text,p_request uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  lead public.prephub_leads;
  agent public.prephub_assignment_agents;
  op public.lead_operations;
  assigned text;
  message text;
  log_id uuid;
begin
  if not coalesce((select private.is_manager()),false) then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_request is null or p_track is null or p_track not in ('Credit','Income & debts','Job history','Taxes','Unassigned') then
    raise exception 'Invalid assignment';
  end if;
  select * into lead from public.prephub_leads where id=p_lead for update;
  if not found then raise exception 'Lead unavailable'; end if;
  insert into public.lead_operations(lead_id) values(p_lead) on conflict(lead_id) do nothing;
  select * into op from public.lead_operations where lead_id=p_lead for update;
  if op.deleted_at is not null or op.archived_at is not null or op.purging_at is not null then raise exception 'Lead unavailable'; end if;
  if exists(select 1 from public.lead_communications where id=p_request and lead_id=p_lead and template_key='prephub_agent_assignment') then
    return p_request;
  end if;
  if op.prephub_agent_id is not distinct from p_agent and (p_agent is not null or op.owner_user_id is null) then
    select q.id into log_id from private.prephub_assignment_outbox q
    join public.lead_communications c on c.id=q.id
    where c.lead_id=p_lead and q.agent_id=p_agent and q.state='queued'
    order by c.created_at desc limit 1;
    return log_id;
  end if;
  if p_agent is not null then
    select * into agent from public.prephub_assignment_agents where id=p_agent and active for share;
    if not found then raise exception 'Choose an active agent'; end if;
    assigned:=btrim(concat_ws(' ',lead.first_name,lead.last_name));
    message:='New lead assigned: '||coalesce(nullif(assigned,''),'PrepHub lead')||', '||
      coalesce(nullif(lead.phone,''),'Phone unavailable')||', '||p_track;
  end if;
  update public.lead_operations set prephub_agent_id=p_agent,owner_user_id=null where lead_id=p_lead;
  insert into public.lead_communications(lead_id,channel,direction,provider,template_key,subject,summary,status)
    values(p_lead,'system','internal','manager','prephub_agent_owner','PrepHub assignment',
      case when p_agent is null then 'Owner removed' else 'Assigned to '||agent.name end,'completed');
  if p_agent is null then return null; end if;
  insert into public.lead_communications(id,lead_id,channel,direction,provider,template_key,subject,summary,status,metadata)
    values(p_request,p_lead,'system','internal','twilio','prephub_agent_assignment','Text to assigned agent',message,'queued',
      jsonb_build_object('recipient','assignment_agent','agent',agent.name)) returning id into log_id;
  insert into private.prephub_assignment_outbox(id,agent_id,phone,body) values(log_id,agent.id,agent.phone,message);
  return log_id;
end;
$$;

create function public.prephub_assignment_text_claim(p_id uuid)
returns jsonb language sql security definer set search_path='' as $$
  with locked as (
    select q.id, (a.active and a.phone=q.phone and o.prephub_agent_id=q.agent_id and
      o.archived_at is null and o.deleted_at is null and o.purging_at is null) as allowed
    from private.prephub_assignment_outbox q
    join public.prephub_assignment_agents a on a.id=q.agent_id
    join public.lead_communications c on c.id=q.id
    join public.lead_operations o on o.lead_id=c.lead_id
    where q.id=p_id and q.state='queued' for update of q
  ), claimed as (
    update private.prephub_assignment_outbox q set state=case when l.allowed then 'sending' else 'canceled' end
    from locked l where q.id=l.id returning q.*
  ), canceled as (
    update public.lead_communications c set status='canceled' from claimed q where c.id=q.id and q.state='canceled'
  )
  select jsonb_build_object('phone',phone,'body',body) from claimed where state='sending'
$$;

create function public.prephub_assignment_text_finish(p_id uuid,p_state text,p_sid text)
returns void language sql security definer set search_path='' as $$
  with changed as (
    update private.prephub_assignment_outbox set state=p_state
    where id=p_id and state='sending' and p_state in ('sent','failed','uncertain') returning id
  )
  update public.lead_communications c set status=case when p_state='sent' then 'sent' else 'failed' end,
    provider_message_id=p_sid, metadata=c.metadata||jsonb_build_object('dispatch',p_state), occurred_at=now()
  from changed where c.id=changed.id
$$;

revoke all on function public.manager_prephub_assign(uuid,uuid,text,uuid) from public, anon;
grant execute on function public.manager_prephub_assign(uuid,uuid,text,uuid) to authenticated;
revoke all on function public.prephub_assignment_text_claim(uuid), public.prephub_assignment_text_finish(uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.prephub_assignment_text_claim(uuid), public.prephub_assignment_text_finish(uuid,text,text)
  to service_role;

-- Explicit lead IDs are enrolled only after the approved release. An empty list enables no older leads.
create table private.prephub_credit_journey_enrollment (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  enrolled_at timestamptz not null default now()
);
alter table private.prephub_credit_journey_enrollment enable row level security;
revoke all on private.prephub_credit_journey_enrollment from public, anon, authenticated;

create or replace function public.prephub_credit_journey_released(p_lead uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.credit_journey_release r
    join public.prephub_leads l on l.id=p_lead
    left join private.prephub_credit_journey_enrollment e on e.lead_id=l.id
    where r.singleton and r.enabled_at<=now()
      and (l.created_at>=r.enabled_at or e.enrolled_at<=now())
      and not private.prephub_report_cohort(l.id))
$$;

-- Older leads keep their original schedule. Previously elapsed steps are not replayed on enrollment.
create function private.prephub_enrollment_no_replay()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.test_run is null and exists (
    select 1 from private.prephub_credit_journey_enrollment e
    where e.lead_id=new.lead_id and new.due_at<e.enrolled_at
  ) then return null; end if;
  return new;
end;
$$;
create trigger prephub_enrollment_no_replay before insert on private.credit_journey_deliveries
  for each row execute function private.prephub_enrollment_no_replay();
