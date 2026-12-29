-- PREPHUB and Program Tracks share updates both ways, and Daisy's unanswered live-event calls reach the lead's history.
create or replace function pg_temp.swap(d text, a text, b text) returns text language plpgsql as $f$
begin
 if (length(d)-length(replace(d,a,'')))/length(a) <> 1 then raise exception 'expected one match: %', left(a,80); end if;
 return replace(d,a,b);
end $f$;

-- 1. An unanswered call broke the save ('no-answer' is not a status here). Stored the way the other callers store it.
do $m$ begin execute pg_temp.swap(pg_temp.swap(pg_get_functiondef('public.event_call(uuid,text,jsonb)'::regprocedure),
 $a$subject,summary,status,provider_message_id) values$a$, $b$subject,summary,status,provider_message_id,metadata) values$b$),
 $a$case when c.status = 'done' then 'answered' else 'no-answer' end,c.sid);$a$,
 $b$case when c.status = 'done' then 'answered' else 'failed' end,c.sid,case when c.status = 'done' then '{}'::jsonb else '{"outcome":"no_answer","provider_call_status":"no-answer"}'::jsonb end);$b$);
end $m$;

-- 2. PREPHUB to Program Tracks: a finished step clears its problem right away. The lead's own record is read first, so the newest answer wins.
do $m$ declare d text := pg_get_functiondef('private.program_lanes(uuid,boolean)'::regprocedure); begin
 d := pg_temp.swap(d,'coalesce(r.w_score,greatest(','coalesce(case when r.w_score=r.credit_score then r.w_score end,greatest(');
 d := pg_temp.swap(d,'coalesce(r.w_income,nullif(r.household_income,0)::numeric) inc','coalesce(nullif(r.household_income,0)::numeric,r.w_income) inc');
 d := pg_temp.swap(d,'coalesce(r.w_price,nullif(r.home_price,0))::numeric price','coalesce(nullif(r.home_price,0),r.w_price)::numeric price');
 d := pg_temp.swap(d,$a$coalesce(r.w_hh,case when a->>'household_size' ~ '^[1-9]' then least((a->>'household_size')::int,8) end) hh$a$,$b$coalesce(case when a->>'household_size' ~ '^[1-9]' then least((a->>'household_size')::int,8) end,r.w_hh) hh$b$);
 d := pg_temp.swap(d,$a$coalesce(r.w_saved,nullif(a->>'savings_range','')) saved, coalesce(r.w_pay,nullif(a->>'pay_type','')) pay$a$,$b$coalesce(nullif(a->>'savings_range',''),r.w_saved) saved, coalesce(nullif(a->>'pay_type',''),r.w_pay) pay,
  exists(select 1 from public.preparation_tasks q where q.lead_id=r.id and q.completed and q.task_key='dti') inc_done$b$);
 d := pg_temp.swap(d,'case when r.w_job is not null then',$b$exists(select 1 from public.preparation_tasks q where q.lead_id=r.id and q.completed and q.task_key='job') or case when r.w_job is not null then$b$);
 d := pg_temp.swap(d,'case when r.w_taxes is not null then',$b$exists(select 1 from public.preparation_tasks q where q.lead_id=r.id and q.completed and q.task_key='taxes') or case when r.w_taxes is not null then$b$);
 d := pg_temp.swap(d,$a$case when inc<60000 then 'income' end$a$,$b$case when inc<60000 and not inc_done then 'income' end$b$);
 execute d;
end $m$;

-- 3. Program Tracks to PREPHUB: what the team enters lands on the lead's record. The answer it replaced is kept beside it.
create or replace function private.share_lane_answer(p_lead uuid, p_field text) returns void language plpgsql security definer set search_path to '' as $f$
declare w private.program_lane_answers; l public.prephub_leads; was jsonb; val jsonb;
begin
 select * into w from private.program_lane_answers where lead_id=p_lead; select * into l from public.prephub_leads where id=p_lead for update;
 if w.lead_id is null or l.id is null then return; end if;
 val := case p_field when 'score' then to_jsonb(w.score) when 'price' then to_jsonb(w.price) when 'income' then to_jsonb(w.income) when 'saved' then to_jsonb(w.saved) when 'pay' then to_jsonb(w.pay) when 'household' then to_jsonb(w.household) end;
 was := case p_field when 'score' then to_jsonb(l.credit_score) when 'price' then to_jsonb(l.home_price) when 'income' then to_jsonb(l.household_income) when 'saved' then l.assessment->'savings_range' when 'pay' then l.assessment->'pay_type' when 'household' then l.assessment->'household_size' end;
 if val is null or val='null'::jsonb or val is not distinct from was then return; end if;
 update public.prephub_leads set credit_score=case when p_field='score' then w.score else credit_score end, home_price=case when p_field='price' then w.price::int else home_price end,
  household_income=case when p_field='income' then w.income::int else household_income end,
  assessment=coalesce(assessment,'{}'::jsonb)||case p_field when 'saved' then jsonb_build_object('savings_range',w.saved) when 'pay' then jsonb_build_object('pay_type',w.pay) when 'household' then jsonb_build_object('household_size',w.household) else '{}'::jsonb end
   ||jsonb_build_object('manager_answers',coalesce(assessment->'manager_answers','{}'::jsonb)||jsonb_build_object(p_field,jsonb_build_object('was',was,'now',val,'at',now())))
 where id=p_lead;
end $f$;
revoke all on function private.share_lane_answer(uuid,text) from public, anon, authenticated;
do $m$ begin execute pg_temp.swap(pg_get_functiondef('public.program_lane_answer(uuid,text,text)'::regprocedure),
 'return (select r.row_data from private.program_lanes(p_lead,true) r);','perform private.share_lane_answer(p_lead,p_field);
 return (select r.row_data from private.program_lanes(p_lead,true) r);'); end $m$;

-- 4. The unanswered December 28 calls the save rejected.
insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,metadata,occurred_at)
select c.lead_id,'call','outbound','twilio','event_daisy_call','PREPHUB Live call','no_answer','failed',jsonb_build_object('outcome','no_answer','provider_call_status','no-answer','backfilled',true,'event_call_id',c.id),c.created_at
from private.event_calls c where c.status='failed' and not c.result ? 'owner_test' and c.created_at>='2026-12-28' and c.created_at<'2026-12-29'
 and not exists(select 1 from public.lead_communications m where m.metadata->>'event_call_id'=c.id::text);
