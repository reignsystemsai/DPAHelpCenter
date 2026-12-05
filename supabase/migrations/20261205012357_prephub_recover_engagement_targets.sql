-- Recover #175 after release #30 stopped before applying the original migration.
-- Keep the same definitions and safely replace an existing formatter or trigger.
create or replace function private.prephub_engagement_targets(p_as_of timestamptz)
returns jsonb language sql stable set search_path='' as $$
with bounds as (
  select p_as_of as ends_at,p_as_of-interval '168 hours' as starts_at
), scope as materialized (
  select l.id,l.created_at,l.claimed_at,l.dpa_entered_at
  from public.prephub_leads l
  left join public.lead_operations o on o.lead_id=l.id
  where l.created_at<p_as_of and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    and not private.prephub_report_cohort(l.id)
    and l.assessment#>>'{test_cohort,is_test}' is distinct from 'true'
    and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
    and l.lead_id !~* '(^test|[-_]test[-_])'
    and lower(l.first_name) not in ('test','qa')
    and private.prephub_e164(l.phone) is distinct from '+16892828783'
    and private.prephub_e164(l.phone) is distinct from '+13055189384'
    and lower(btrim(l.email)) not in ('info@dpahelpcenter.com','drtglobal@gmail.com')
), intake as (
  select s.* from scope s cross join bounds b where s.created_at>=b.starts_at
), contacted as (
  select count(*) as eligible,count(*) filter(where
    exists(select from public.lead_communications c
      where c.lead_id=l.id and c.direction='outbound' and c.channel in ('email','sms','call')
        and c.provider_message_id is not null and c.status is distinct from 'failed'
        and c.metadata->>'test' is distinct from 'true' and c.template_key not like '%owner_forward%'
        and c.occurred_at>=l.created_at and c.occurred_at<=l.created_at+interval '5 minutes')
    or exists(select from public.daisy_crm_actions a
      where a.lead_id=l.id and a.kind='call' and a.provider_id is not null
        and a.executed_at>=l.created_at and a.executed_at<=l.created_at+interval '5 minutes')
  ) as met from intake l where l.created_at<=p_as_of-interval '5 minutes'
), logged_in as (
  select count(*) as eligible,count(*) filter(where
    l.claimed_at between l.created_at and l.created_at+interval '48 hours'
    or exists(select from public.prephub_page_presence v where v.lead_id=l.id
      and v.seen_at between l.created_at and l.created_at+interval '48 hours')
  ) as met from intake l where l.created_at<=p_as_of-interval '48 hours'
), advanced as (
  select count(*) as eligible,count(*) filter(where
    exists(select from public.prephub_funnel_milestones m where m.lead_id=l.id
      and m.reached_at>=b.starts_at and m.reached_at<b.ends_at)
    or exists(select from public.prephub_application_audit a where a.lead_id=l.id
      and a.event in ('created','submitted') and a.occurred_at>=b.starts_at and a.occurred_at<b.ends_at)
  ) as met
  from scope l cross join bounds b
  where l.created_at<=b.starts_at
    and not exists(select from public.prephub_funnel_milestones m where m.lead_id=l.id
      and m.stage='closed' and m.reached_at<b.starts_at)
), ready as (
  select l.id,least(l.dpa_entered_at,m.reached_at) as ready_at
  from scope l left join public.prephub_funnel_milestones m on m.lead_id=l.id and m.stage='100'
), started as (
  select count(*) as eligible,count(*) filter(where
    first_start.at between r.ready_at and r.ready_at+interval '72 hours') as met
  from ready r cross join bounds b
  cross join lateral (
    select least(
      (select min(s.created_at) from public.prephub_application_starts s where s.lead_id=r.id),
      (select min(a.occurred_at) from public.prephub_application_audit a
        where a.lead_id=r.id and a.event in ('created','submitted'))
    ) as at
  ) first_start
  where r.ready_at>=b.starts_at and r.ready_at<=b.ends_at-interval '72 hours'
), submitted as (
  select count(distinct a.lead_id) as total from public.prephub_applications a
  join scope s on s.id=a.lead_id cross join bounds b
  where a.submitted_at>=b.starts_at and a.submitted_at<b.ends_at
), targets(position,label,current_value,target) as (
  select 1,'Contacted within 5 minutes',case when eligible=0 then 'No eligible leads'
    else round(100.0*met/eligible,1)||'% ('||met||'/'||eligible||')' end,'Within 5 minutes for each new lead' from contacted
  union all select 2,'Logged in within 48 hours',case when eligible=0 then 'No eligible leads'
    else round(100.0*met/eligible,1)||'% ('||met||'/'||eligible||')' end,'60%' from logged_in
  union all select 3,'Advanced at least one stage in 7 days',case when eligible=0 then 'No eligible leads'
    else round(100.0*met/eligible,1)||'% ('||met||'/'||eligible||')' end,'1 stage per active lead every 7 days' from advanced
  union all select 4,'Started an application within 3 days of 100% readiness',case when eligible=0 then 'No eligible leads'
    else round(100.0*met/eligible,1)||'% ('||met||'/'||eligible||')' end,'50%' from started
  union all select 5,'Applications submitted in 7 days',total::text,'3 per week' from submitted
)
select jsonb_build_object('starts_at',b.starts_at,'ends_at',b.ends_at,
  'scope','Rolling 7 days for active production leads. Lead-based rates use completed measurement windows.',
  'targets',(select jsonb_agg(jsonb_build_object('label',label,'current',current_value,'target',target)
    order by position) from targets))
from bounds b
$$;

create or replace function private.prephub_add_engagement_targets_to_report()
returns trigger language plpgsql set search_path='' as $$
declare
  snapshot jsonb;
  report_slot timestamptz:=substring(new.event_key from length('half-hour:')+1)::timestamptz;
  lines text;
begin
  begin
    snapshot:=private.prephub_engagement_targets(report_slot);
  exception when others then
    raise log 'PREPHUB engagement target calculation failed (%)', sqlstate;
    new.content:=new.content||E'\n\nENGAGEMENT TARGETS\nTarget results are unavailable for this report.';
    return new;
  end;
  select string_agg((r.value->>'label')||' · Current '||(r.value->>'current')||' · Target '||(r.value->>'target'),
      E'\n' order by r.ordinality)
    into lines from jsonb_array_elements(snapshot->'targets') with ordinality r;
  new.content:=new.content||E'\n\nENGAGEMENT TARGETS\n'||(snapshot->>'scope')||E'\n'||lines;
  update public.prephub_half_hour_reports set metrics=metrics||jsonb_build_object('engagement_targets',snapshot)
    where slot_at=report_slot;
  return new;
end
$$;

revoke all on function private.prephub_engagement_targets(timestamptz) from public,anon,authenticated;
revoke all on function private.prephub_add_engagement_targets_to_report() from public,anon,authenticated;

create or replace trigger prephub_attach_engagement_targets before insert on public.prephub_audit_outbox
for each row when (new.channel='email' and new.purpose='summary' and new.event_key like 'half-hour:%')
execute function private.prephub_add_engagement_targets_to_report();
