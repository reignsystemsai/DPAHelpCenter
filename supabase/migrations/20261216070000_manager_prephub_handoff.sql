-- Extend the #589 realtime ledger without counting handoff-only events as engagement.
alter table public.manager_prephub_activity
  drop constraint manager_prephub_activity_action_check,
  add constraint manager_prephub_activity_action_check check (action between 0 and 20);

create function private.capture_prephub_handoff()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.manager_prephub_activity(lead_id,action,occurred_at)
  values (new.lead_id,
    case new.event_type when 'manager_live_call_held' then 19 else 20 end,
    new.created_at)
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.capture_prephub_handoff() from public, anon, authenticated;
create trigger capture_prephub_handoff after insert on public.prephub_workflow_events
  for each row when (new.event_type in ('manager_live_call_held','manager_lender_approval_recorded'))
  execute function private.capture_prephub_handoff();

insert into public.manager_prephub_activity(lead_id,action,occurred_at)
select lead_id,case event_type when 'manager_live_call_held' then 19 else 20 end,created_at
from public.prephub_workflow_events
where event_type in ('manager_live_call_held','manager_lender_approval_recorded')
on conflict do nothing;

create function public.manager_record_prephub_handoff(p_lead uuid,p_event text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_manager(),false) then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  if p_event is null or p_event not in ('manager_live_call_held','manager_lender_approval_recorded') then
    raise exception 'Unknown handoff event';
  end if;
  if not exists (
    select 1 from public.prephub_leads l
    left join public.lead_operations o on o.lead_id=l.id
    where l.id=p_lead and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
      and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
  ) then raise exception 'PrepHub lead unavailable'; end if;

  insert into public.prephub_workflow_events(lead_id,event_key,event_type,data)
  values (p_lead,'manager-handoff:' || p_lead || ':' || p_event,p_event,
    jsonb_build_object('actor_id',auth.uid()))
  on conflict (event_key) do nothing;
end;
$$;
revoke all on function public.manager_record_prephub_handoff(uuid,text) from public, anon, authenticated;
grant execute on function public.manager_record_prephub_handoff(uuid,text) to authenticated;

create function public.manager_prephub_dashboard()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with cohort as materialized (
    select (row->>'id')::uuid id, row
    from jsonb_array_elements(public.manager_prephub_numbers()) row
  ), submissions as (
    select s.lead_id,min(s.submitted_at) submitted_at
    from (
      select a.lead_id,a.submitted_at
      from public.prephub_applications a join cohort c on c.id=a.lead_id
      where a.submitted_at is not null
      union all
      select a.lead_id,a.occurred_at
      from public.prephub_application_audit a join cohort c on c.id=a.lead_id
      where a.event='submitted'
    ) s group by s.lead_id
  ), archived as (
    select o.lead_id, (o.archived_at at time zone 'America/New_York')::date archive_day
    from public.lead_operations o join public.prephub_leads l on l.id=o.lead_id
    where (select auth.uid()) is not null and (select private.is_manager())
      and o.archived_at is not null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
      and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
  )
  select jsonb_build_object(
    'cohort',coalesce((
      select jsonb_agg(c.row || jsonb_build_object('application_submitted_at',s.submitted_at)
        order by c.row->>'intake_day' desc,c.id)
      from cohort c left join submissions s on s.lead_id=c.id
    ),'[]'::jsonb),
    'archived',coalesce((
      select jsonb_agg(jsonb_build_object('id',a.lead_id,'archive_day',a.archive_day)
        order by a.archive_day desc,a.lead_id) from archived a
    ),'[]'::jsonb)
  )
$$;
revoke all on function public.manager_prephub_dashboard() from public, anon, authenticated;
grant execute on function public.manager_prephub_dashboard() to authenticated;
