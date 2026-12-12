create table private.prephub_intake_receipts (
  submission_key text primary key,
  lead_key text not null,
  received_at timestamptz not null default now(),
  saved_at timestamptz,
  failure_code text,
  payload jsonb,
  lead_record uuid references public.prephub_leads(id) on delete set null
);
alter table private.prephub_intake_receipts enable row level security;
revoke all on private.prephub_intake_receipts from public, anon, authenticated, service_role;

create function public.prephub_intake_receipt(p_key text,p_lead text,p_payload jsonb,p_saved uuid default null,p_failure text default null)
returns void language plpgsql security definer set search_path='' as $$
declare alert_key text; endpoint_key text;
begin
  if p_key !~ '^[0-9a-f]{64}$' or not coalesce(p_lead ~ '^DPA-[A-Za-z0-9-]{1,96}$',false)
     or (p_payload is not null and (jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>64000)) then
    raise exception 'Invalid intake receipt';
  end if;
  if p_saved is not null and not exists(select from public.prephub_leads where id=p_saved and lead_id=p_lead) then
    raise exception 'Lead confirmation does not match the intake';
  end if;
  insert into private.prephub_intake_receipts as r(submission_key,lead_key,payload,lead_record,saved_at,failure_code)
    values(p_key,p_lead,p_payload,p_saved,case when p_saved is not null then now() end,left(p_failure,30))
  on conflict (submission_key) do update set
    lead_record=coalesce(excluded.lead_record,r.lead_record),
    saved_at=coalesce(r.saved_at,excluded.saved_at),
    payload=case when excluded.saved_at is not null then null else coalesce(r.payload,excluded.payload) end,
    failure_code=case when excluded.saved_at is not null then null else coalesce(r.failure_code,excluded.failure_code) end
  where r.lead_key=p_lead;

  if p_failure is not null and p_saved is null and
    not exists(select from public.prephub_leads where lead_id=p_lead)
    and exists(select from private.prephub_intake_receipts where submission_key=p_key and saved_at is null) then
    alert_key:='prephub-intake-failed:'||substr(p_key,1,28);
    select decrypted_secret into endpoint_key from vault.decrypted_secrets where name='doug_business_alerts_ingest_key';
    if endpoint_key is not null then
      perform net.http_post(
        url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/doug-business-alerts',
        headers:=jsonb_build_object('Content-Type','application/json','x-business-alerts-key',endpoint_key),
        body:=jsonb_build_object('event_key',alert_key,'kind','failed','source','PREPHUB Intake','urgency','critical',
          'summary','A validated Readiness Assessment did not save to PREPHUB.',
          'next_step','Review the private intake receipt, retry the save, and verify the lead record.'),
        timeout_milliseconds:=12000);
    else
      insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
        values(alert_key,'failed','PREPHUB Intake','A validated Readiness Assessment did not save to PREPHUB.',
        'Review the private intake receipt and retry the save.','logged') on conflict(event_key) do nothing;
    end if;
  end if;
end;
$$;
revoke all on function public.prephub_intake_receipt(text,text,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.prephub_intake_receipt(text,text,jsonb,uuid,text) to service_role;

create function private.prephub_persist_claim_stage()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.claimed_at is null or new.claimed_at is not distinct from old.claimed_at then return new; end if;
  update public.lead_operations o
  set department_status=jsonb_set(coalesce(o.department_status,'{}'::jsonb),'{prep_fields}',
    coalesce(o.department_status->'prep_fields','{}'::jsonb)||jsonb_build_object(
        'prep_group','Engaged Leads','prep_group_updated_at',new.claimed_at),true)
  where o.lead_id=new.id and o.archived_at is null and o.deleted_at is null
    and new.nurture_track='prephub'
    and coalesce(o.department_status#>>'{prep_fields,prep_group}','') in ('','New Leads','Engaged Leads')
    and coalesce(o.department_status#>>'{prep_fields,prep_group_updated_at}','')<=to_char(new.claimed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  return new;
end;
$$;
revoke all on function private.prephub_persist_claim_stage() from public,anon,authenticated,service_role;
create trigger prephub_persist_claim_stage after update of claimed_at on public.prephub_leads
  for each row execute function private.prephub_persist_claim_stage();

-- Keep actual sales pipeline stages and manual overrides intact while backfilling PREPHUB engagement.
update public.lead_operations o
set department_status=jsonb_set(coalesce(o.department_status,'{}'::jsonb),'{prep_fields}',
    coalesce(o.department_status->'prep_fields','{}'::jsonb)||jsonb_build_object(
    'prep_group','Engaged Leads','prep_group_updated_at',l.claimed_at),true)
from public.prephub_leads l
where l.id=o.lead_id and l.nurture_track='prephub' and l.claimed_at is not null
  and l.created_at>=now()-interval '14 days' and o.archived_at is null and o.deleted_at is null
  and coalesce(o.department_status#>>'{prep_fields,prep_group}','')=''
  and l.assessment->>'owner_test' is distinct from 'true'
  and l.assessment#>>'{test_cohort,is_test}' is distinct from 'true';

create function public.prephub_intake_business_counts()
returns jsonb language sql stable security definer set search_path='' as $$
  with cohort as (
    select l.claimed_at,l.nurture_track,l.assessment,
      coalesce(l.assessment->>'owner_test','')='true'
        or coalesce(l.assessment#>>'{test_cohort,is_test}','')='true'
        or coalesce(l.assessment#>>'{manychat,is_test}','')='true'
        or lower(l.email)='drtglobal@gmail.com' as test
    from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    where l.created_at>=now()-interval '48 hours' and l.assessment->>'submit_type'='qualification_final'
       and o.archived_at is null and o.deleted_at is null
  )
  select jsonb_build_object('saved',count(*) filter(where not test),
     'engaged',count(*) filter(where not test and claimed_at is not null and nurture_track='prephub'),
     'test_saved',count(*) filter(where test),
     'test_engaged',count(*) filter(where test and claimed_at is not null and nurture_track='prephub'),
     'as_of',now()) from cohort
$$;
revoke all on function public.prephub_intake_business_counts() from public,anon,authenticated;
grant execute on function public.prephub_intake_business_counts() to service_role;
