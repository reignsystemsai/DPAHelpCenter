-- Applications use a restrictive foreign key. Remove the application only
-- after the same Trash version and pending-action checks as the lead.
create or replace function public.finalize_trashed_lead(p_lead uuid, p_deleted timestamptz)
returns boolean language plpgsql security invoker set search_path=public as $$
begin
 perform 1 from lead_operations where lead_id=p_lead and deleted_at=p_deleted and purging_at is not null for update;
 if not found then raise exception 'Trash record changed; deletion stopped'; end if;
 if exists(select 1 from daisy_crm_actions where lead_id=p_lead and status in ('executing','submitted')) then
   raise exception 'A call or action is still pending; reconcile it before deleting';
 end if;
 update daisy_call_scripts set source_action_id=null where source_action_id in(select id from daisy_crm_actions where lead_id=p_lead);
 delete from daisy_crm_actions where lead_id=p_lead;
 delete from prephub_followup_jobs where lead_id=p_lead;
 delete from prephub_contact_preferences where lead_id=p_lead;
 delete from prephub_document_packets where lead_id=p_lead;
 delete from prephub_documents where lead_id=p_lead;
 delete from prephub_document_workspaces where lead_id=p_lead;
 delete from integration_events where lead_id=p_lead;
 delete from webinar_registrations where lead_id=p_lead;
 delete from prephub_application_audit where lead_id=p_lead;
 delete from prephub_application_coborrowers where lead_id=p_lead;
 delete from prephub_applications where lead_id=p_lead;
 delete from prephub_leads where id=p_lead;
 return found;
end;
$$;

-- The retention runner can consume an exact, expiring snapshot supplied by a
-- database administrator for an already-approved cleanup. The runner cannot
-- authorize a snapshot or add records to it.
create table if not exists private.manager_trash_approved_snapshots (
  id uuid primary key default gen_random_uuid(),
  items jsonb not null check (jsonb_typeof(items)='array' and jsonb_array_length(items) between 1 and 10),
  expires_at timestamptz not null default now()+interval '15 minutes',
  consumed_at timestamptz
);
alter table private.manager_trash_approved_snapshots enable row level security;
revoke all on private.manager_trash_approved_snapshots from public, anon, authenticated, service_role;

create or replace function public.manager_take_approved_trash_snapshot(p_id uuid)
returns jsonb language sql security definer set search_path='' as $$
  update private.manager_trash_approved_snapshots
  set consumed_at=now()
  where id=p_id and consumed_at is null and expires_at>now()
  returning items;
$$;

revoke all on function public.manager_take_approved_trash_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.manager_take_approved_trash_snapshot(uuid) to service_role;
