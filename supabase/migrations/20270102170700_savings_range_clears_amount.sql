-- Sent again under its own number: 20270102160000 was already taken by the Realtor hub, so that copy never ran.
-- Savings picked by the team is a range. The exact dollars from the website form no longer count once it changes,
-- or the score and the Scenario Desk would keep reading the old amount.
create or replace function private.share_lane_answer(p_lead uuid, p_field text) returns void language plpgsql security definer set search_path to '' as $$
declare w private.program_lane_answers; l public.prephub_leads; was jsonb; val jsonb;
begin
 select * into w from private.program_lane_answers where lead_id=p_lead; select * into l from public.prephub_leads where id=p_lead for update;
 if w.lead_id is null or l.id is null then return; end if;
 val := case p_field when 'score' then to_jsonb(w.score) when 'price' then to_jsonb(w.price) when 'income' then to_jsonb(w.income) when 'saved' then to_jsonb(w.saved) when 'pay' then to_jsonb(w.pay) when 'household' then to_jsonb(w.household) end;
 was := case p_field when 'score' then to_jsonb(l.credit_score) when 'price' then to_jsonb(l.home_price) when 'income' then to_jsonb(l.household_income) when 'saved' then l.assessment->'savings_range' when 'pay' then l.assessment->'pay_type' when 'household' then l.assessment->'household_size' end;
 if val is null or val='null'::jsonb or val is not distinct from was then return; end if;
 update public.prephub_leads set credit_score=case when p_field='score' then w.score else credit_score end, home_price=case when p_field='price' then w.price::int else home_price end,
  household_income=case when p_field='income' then w.income::int else household_income end,
  assessment=(case when p_field='saved' then coalesce(assessment,'{}'::jsonb)-'savings_amount' else coalesce(assessment,'{}'::jsonb) end)||case p_field when 'saved' then jsonb_build_object('savings_range',w.saved) when 'pay' then jsonb_build_object('pay_type',w.pay) when 'household' then jsonb_build_object('household_size',w.household) else '{}'::jsonb end
   ||jsonb_build_object('manager_answers',coalesce(assessment->'manager_answers','{}'::jsonb)||jsonb_build_object(p_field,jsonb_build_object('was',was,'now',val,'at',now())))
 where id=p_lead;
end $$;
revoke all on function private.share_lane_answer(uuid,text) from public,anon,authenticated;
