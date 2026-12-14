create function public.prephub_manager_engagement(p_lead uuid default null)
returns table(id uuid, engaged boolean, reason text, at timestamptz)
language sql stable security definer set search_path='' as $$
  with people as (
    select l.id,l.claimed_at,l.initial_readiness_score,l.current_readiness_score
    from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    where (p_lead is null or l.id=p_lead) and o.archived_at is null
      and o.deleted_at is null and o.purging_at is null
  ), signals as (
    select l.id,'PrepHub login'::text reason,l.claimed_at at from people l
    union all
    select c.lead_id,
      case when c.direction='inbound' then 'Client reply or inbound contact'
           when c.channel='email' then 'Email opened or clicked'
           else 'Answered Daisy' end,
      coalesce(c.occurred_at,c.created_at)
    from public.lead_communications c join people l on l.id=c.lead_id
    where (c.direction='inbound' and (c.channel<>'call' or c.status in ('answered','connected')
                or c.metadata->>'client_response_recorded'='true'))
      or (c.channel='email' and (c.status in ('opened','clicked') or c.metadata->>'resend_open_seen'='true'))
      or (c.channel='call' and (c.status in ('answered','connected') or c.metadata->>'client_response_recorded'='true'))
    union all
    select a.lead_id,'Email opened or clicked',greatest(a.clicked_at,a.opened_at)
    from private.prephub_email_activity a join people l on l.id=a.lead_id
    union all
    select h.lead_id,'Answered Daisy or requested a callback',coalesce(h.last_call_at,h.updated_at)
    from public.helux_cases h join people l on l.id=h.lead_id
    where h.metadata->>'deleted_at' is null and h.metadata->>'archived_at' is null
      and (h.metadata->>'client_response_recorded'='true' or
        regexp_replace(lower(h.last_call_result),'[[:space:]-]+','_','g') in
          ('answered','connected','interested','callback_requested','callback_scheduled','human_answered','conversation_completed'))
    union all
    select c.lead_id,'Instagram DM conversation',m.occurred_at
    from public.ig_dm_conversations c join people l on l.id=c.lead_id
    join public.ig_dm_messages m on m.conversation_id=c.id
    where c.is_test is not true and m.direction='inbound'
    union all
    select d.lead_id,'Instagram DM conversation',t.last_inbound_at
    from private.dot_prephub_links d join people l on l.id=d.lead_id
    join public.prephub_dot_ig_agent_thread t on t.contact_id=d.contact_id
    where d.is_test is not true
    union all
    select p.lead_id,'Client reply, requested help, or requested a callback',
      greatest(p.last_reply_at,p.interested_at,p.callback_requested_at)
    from public.prephub_contact_preferences p join people l on l.id=p.lead_id
    union all
    select p.lead_id,'PrepHub login',p.seen_at
    from public.prephub_page_presence p join people l on l.id=p.lead_id
    union all
    select d.lead_id,'Saved PrepHub progress',coalesce(d.saved_at,d.created_at)
    from public.prephub_documents d join people l on l.id=d.lead_id where d.state='saved'
    union all
    select w.lead_id,'Saved PrepHub progress',w.updated_at
    from public.prephub_credit_workbooks w join people l on l.id=w.lead_id
    union all
    select r.lead_id,'Saved PrepHub progress',r.created_at
    from public.prephub_credit_reports r join people l on l.id=r.lead_id
  ), latest as (
    select distinct on (s.id) s.id,s.reason,s.at from signals s
    where s.at is not null order by s.id,s.at desc,s.reason
  )
  select l.id, s.at is not null and coalesce(l.initial_readiness_score,l.current_readiness_score) is not null,
    coalesce(s.reason,'No client engagement recorded'),s.at
  from people l left join latest s on s.id=l.id;
$$;

revoke all on function public.prephub_manager_engagement(uuid) from public, anon, authenticated;
grant execute on function public.prephub_manager_engagement(uuid) to service_role;

create function private.audit_lead_archival()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.prephub_workflow_events(lead_id,event_key,event_type,data)
  values (new.lead_id,'archive-change:'||gen_random_uuid(),'manager_archive_changed',
    jsonb_build_object('actor_id',auth.uid(),'writer_role',current_setting('role',true),
      'old_archived_at',old.archived_at,'new_archived_at',new.archived_at,
      'in_trash',new.deleted_at is not null));
  return new;
end;
$$;

revoke all on function private.audit_lead_archival() from public, anon, authenticated, service_role;
create trigger audit_lead_archival after update of archived_at on public.lead_operations
for each row when (old.archived_at is distinct from new.archived_at)
execute function private.audit_lead_archival();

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
 delete from prephub_applications where lead_id=p_lead;
 delete from prephub_leads where id=p_lead;
 return found;
end;
$$;
