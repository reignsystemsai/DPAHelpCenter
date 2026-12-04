create table private.prephub_cohort_runner_settings (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false
);
insert into private.prephub_cohort_runner_settings(singleton) values(true);
create table private.prephub_cohort_attempts (
 slot_at timestamptz not null,sample_no integer not null check(sample_no between 1 and 8),
 lead_key text not null unique,request_id bigint,primary key(slot_at,sample_no)
);
alter table private.prephub_cohort_runner_settings enable row level security;
alter table private.prephub_cohort_attempts enable row level security;

create function private.prephub_run_test_cohort(p_slot timestamptz)
returns integer language plpgsql security definer set search_path='' as $$
declare
 item record;
 key text:=to_char(p_slot at time zone 'UTC','YYYYMMDDHH24MI');
 lead_key text;
 request bigint;
 contact boolean;
 registered integer:=0;
begin
 if not exists(select from private.prephub_cohort_runner_settings where singleton and enabled) then return 0; end if;
 if p_slot<now()-interval '5 minutes' or p_slot>now()+interval '10 minutes' then return 0; end if;
 if (p_slot at time zone 'America/New_York')::time not between time '08:00' and time '20:00'
   or extract(minute from p_slot) not in (0,30) then return 0; end if;
 if not pg_try_advisory_xact_lock(hashtextextended(key,62217)) then return 0; end if;
 for item in select * from (values
  (1,'Doug','TestRun100','doug100','FL','Orlando','32801',100,true),
  (2,'Doug','TestRun75','doug75','FL','Orlando','32801',75,true),
  (3,'Test01','Lead','test01','FL','Tampa','33602',0,true),
  (4,'Test02','Lead','test02','GA','Atlanta','30303',25,true),
  (5,'Test03','Lead','test03','FL','Jacksonville','32202',50,true),
  (6,'Test04','Lead','test04','GA','Savannah','31401',75,true),
  (7,'Test05','Lead','test05','FL','Miami','33131',100,true),
  (8,'Test06','RepeatBuyer','test06','GA','Columbus','31901',50,false)
 ) s(n,first_name,last_name,alias,state,city,zip,score,first_home) loop
   contact:=item.n<=2;
   lead_key:='DPA-COHORT-'||key||'-'||item.n;
   insert into private.prephub_cohort_attempts(slot_at,sample_no,lead_key) values(p_slot,item.n,lead_key)
     on conflict(slot_at,sample_no) do nothing;
   if not found then continue; end if;
   request:=net.http_post(url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-intake',
     headers:=jsonb_build_object('Content-Type','application/json','Origin','https://www.dpahelpcenter.com',
       'x-worker-secret',public.prephub_autopilot_secret()),
     body:=jsonb_build_object('lead_id',lead_key,'first_name',item.first_name,'last_name',item.last_name||'-'||key,
       'item_name',item.first_name||' '||item.last_name||'-'||key,'email','drtglobal+'||item.alias||'@gmail.com',
       'phone',case when contact then '6892828783' else '555010'||lpad(item.n::text,4,'0') end,
       'state',item.state,'city',item.city,'zip',item.zip,'first_home',case when item.first_home then 'yes' else 'no' end,
       'source','DPA Help Center website','landing_path','/','submit_type','qualification_final','final_submitted','Yes',
       'submission_stage','Submit Final','final_submitted_at',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
       'home_price',300000,'estimated_dpa',12000,'readiness_score',item.score,
       'credit_answered','Yes','income_answered','Yes','employment_answered','Yes','taxes_answered','Yes',
       'credit_640_plus',case when item.score>=25 then 'Yes' else 'No' end,'credit_score',case when item.score>=25 then 680 else 580 end,
       'income_70k_plus',case when item.score>=50 then 'Yes' else 'No' end,'household_income',case when item.score>=50 then 85000 else 45000 end,
       'job_history_2yrs',case when item.score>=75 then 'Yes' else 'No' end,'employment_history',case when item.score>=75 then '2 years or more' else 'Less than 2 years' end,
       'tax_returns_2yrs',case when item.score=100 then 'Yes' else 'No' end,'tax_return_history',case when item.score=100 then 'Both years filed' else 'Only 1 year filed' end,
       'route',case when item.score=100 then 'qualified_begin_application' else 'preparation' end,
       'results_url',case when item.score=100 then 'https://www.dpahelpcenter.com/application/' else 'https://www.dpahelpcenter.com/prephub/' end,
       'voice_consent',jsonb_build_object('requested',contact,'disclosure_version','2026-12-01','capture_method','optional_web_checkbox'),
       'marketing_email_consent',jsonb_build_object('opted_in',true,'version','2026-12-02','capture_method','optional_web_checkbox'),
       'sms_consent',jsonb_build_object('opted_in',contact,'disclosure_version','2026-12-01','source_url','https://www.dpahelpcenter.com/'),
       'test_cohort',jsonb_build_object('is_test',true,'source','scheduled-production-test','round_key',key,'kind',case when contact then 'owner' else 'fake' end,'expected_score',item.score)),
     timeout_milliseconds:=25000);
   update private.prephub_cohort_attempts as a set request_id=request where a.slot_at=p_slot and a.sample_no=item.n;
   registered:=registered+1;
 end loop;
 return registered;
end;
$$;
revoke all on function private.prephub_run_test_cohort(timestamptz) from public,anon,authenticated;

select cron.schedule('prephub-test-cohort-intake','25,55 * * * *',$job$
 select private.prephub_run_test_cohort(date_trunc('minute',now()+interval '5 minutes'));
$job$);

CREATE OR REPLACE FUNCTION public.prephub_audit_can_call(p_lead uuid, p_phone text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(select from public.prephub_autopilot_snapshot l where l.id=p_lead
    and private.prephub_e164(l.phone)=p_phone and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and l.stop_reason is null and not coalesce(l.call_paused,false)
    and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
    and l.assessment#>>'{test_cohort,is_test}' is distinct from 'true'
    and not exists(select from public.prephub_leads q where q.id=l.id and lower(q.first_name)='test' and lower(q.last_name)='idontlikespam')
    and p_phone not in ('+16892828783','+13055189384')
    and not exists(select from public.prephub_phone_suppressions where phone=p_phone)
    and not exists(select from private.prephub_sms_suppression where phone=p_phone and stopped)
    and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
    and not exists(select from public.lead_communications c where c.lead_id=l.id and c.direction='inbound'
      and c.channel='email' and c.occurred_at>now()-interval '30 days')
    and (
      (l.assessment#>'{voice_consent,requested}'='true'::jsonb
       and l.assessment#>>'{voice_consent,disclosure_version}'='2026-12-01'
       and l.assessment#>>'{voice_consent,capture_method}'='optional_web_checkbox'
       and l.assessment#>>'{voice_consent,received_at}' is not null
       and private.prephub_e164(l.assessment#>>'{voice_consent,phone}')=p_phone
       and public.prephub_outreach_access(p_phone,'call'))
      or public.manychat_welcome_call_allowed(l.id,p_phone)
      or exists(select from private.prephub_callback_consent c where c.lead_id=l.id and c.phone=p_phone
        and c.email=lower(l.email) and c.signed_at is not null
        and not exists(select from public.prephub_leads recent where private.prephub_e164(recent.phone)=p_phone
          and recent.assessment#>'{voice_consent,requested}'='false'::jsonb
          and (recent.assessment#>>'{voice_consent,received_at}')>to_char(c.signed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
    ));
$function$;
