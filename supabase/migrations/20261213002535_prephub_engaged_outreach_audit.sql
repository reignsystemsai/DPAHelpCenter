create table private.prephub_engaged_outreach_gaps (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  flagged_at timestamptz not null,
  resolved_at timestamptz
);
alter table private.prephub_engaged_outreach_gaps enable row level security;

create function private.prephub_engaged_outreach_candidates()
returns table (lead_id uuid)
language sql stable set search_path = '' as $$
  select l.id
  from public.prephub_leads l
  join public.lead_operations o on o.lead_id = l.id
  where l.nurture_track = 'prephub'
    and lower(coalesce(nullif(o.department_status#>>'{prep_fields,prep_group}',''),o.pipeline_stage)) in ('engaged','engaged leads')
    and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    and l.assessment->>'owner_test' is distinct from 'true'
    and l.assessment#>>'{test_cohort,is_test}' is distinct from 'true'
    and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
    and lower(coalesce(l.email,'')) !~ '^drtglobal([+][^@]+)?@gmail[.]com$'
    and not exists (
      select 1 from public.lead_communications c
      where c.lead_id = l.id and c.direction = 'outbound' and c.channel in ('email','sms','call')
        and (c.status in ('sent','delivered','opened','clicked','answered','completed')
          or (c.channel = 'call' and nullif(c.provider_message_id,'') is not null
            and c.metadata->>'provider_call_status' in ('no-answer','busy')))
    )
    and not exists (
      select 1 from public.prephub_audit_outbox a
      where a.lead_id = l.id and a.status = 'sent' and nullif(a.provider_id,'') is not null
        and a.purpose in ('consent','next_step','ready') and a.channel in ('email','sms')
    )
    and not exists (
      select 1 from public.prephub_followup_jobs j
      where j.lead_id = l.id and j.status = 'sent' and nullif(j.provider_id,'') is not null
        and j.channel in ('email','sms','call')
    )
    and not exists (
      select 1 from public.ig_dm_conversations c join public.ig_dm_messages m on m.conversation_id = c.id
      where c.lead_id = l.id and not c.is_test and m.direction = 'outbound'
    )
$$;

create function private.prephub_audit_engaged_outreach()
returns jsonb language plpgsql set search_path = '' as $$
declare
  current_leads uuid[];
  newly_flagged integer;
  resolved integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('prephub-engaged-outreach-audit')) then
    return jsonb_build_object('state','busy');
  end if;
  select coalesce(array_agg(lead_id),'{}'::uuid[]) into current_leads from private.prephub_engaged_outreach_candidates();
  insert into private.prephub_engaged_outreach_gaps(lead_id,flagged_at)
    select id,statement_timestamp() from unnest(current_leads) id
  on conflict (lead_id) do update set flagged_at=excluded.flagged_at, resolved_at=null
    where prephub_engaged_outreach_gaps.resolved_at is not null;
  get diagnostics newly_flagged = row_count;

  update private.prephub_engaged_outreach_gaps
  set resolved_at=statement_timestamp()
  where resolved_at is null and not (lead_id=any(current_leads));
  get diagnostics resolved = row_count;
  if newly_flagged>0 then
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
    values('prephub-outreach-gap:'||gen_random_uuid(),'blocked','Helix · PREPHUB Auditor',
      format('%s newly flagged Engaged PREPHUB lead(s) have no recorded outbound communication.',newly_flagged),
      'Review Engaged Leads in PREPHUB Manager. No lead was contacted by this audit.','logged');
  end if;
  return jsonb_build_object('state','checked','open',cardinality(current_leads),'new',newly_flagged,'resolved',resolved);
end;
$$;

revoke execute on function private.prephub_engaged_outreach_candidates(),private.prephub_audit_engaged_outreach()
from public,anon,authenticated,service_role;

select cron.schedule('prephub-engaged-outreach-audit','15,45 * * * *',
  'select private.prephub_audit_engaged_outreach()');
