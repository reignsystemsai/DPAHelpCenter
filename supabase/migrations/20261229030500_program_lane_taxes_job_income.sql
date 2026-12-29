-- Taxes, job history and income can now be answered on Program Tracks too. Empty answers change nothing.
alter table private.program_lane_answers add column if not exists taxes text check (taxes in ('yes','no')),
 add column if not exists job text check (job in ('yes','no')), add column if not exists income numeric check (income between 1000 and 2000000);
do $m$
declare d text := pg_get_functiondef('private.program_lanes(uuid,boolean)'::regprocedure); o text; r text[];
begin
 foreach r slice 1 in array array[
  ['w.score w_score', 'w.score w_score, w.taxes w_taxes, w.job w_job, w.income w_income'],
  ['nullif(r.household_income,0)::numeric inc', 'coalesce(r.w_income,nullif(r.household_income,0)::numeric) inc'],
  [' job,
  coalesce(r.current_readiness_score,0)>=100 or', ' job,
  case when r.w_job is not null then r.w_job=''yes'' else coalesce(r.current_readiness_score,0)>=100 or'],
  ['|yes)'' work_ok,
  coalesce(r.current_readiness_score,0)>=100 or', '|yes)'' end work_ok,
  case when r.w_taxes is not null then r.w_taxes=''yes'' else coalesce(r.current_readiness_score,0)>=100 or'],
  ['x.undone_at is null) tax_ok', 'x.undone_at is null) end tax_ok']] loop
  o := d; d := replace(d, r[1], r[2]);
  if (length(o)-length(replace(o,r[1],'')))/length(r[1]) <> 1 then raise exception 'Expected one match for %', r[1]; end if;
 end loop;
 execute d;
end $m$;
create or replace function public.program_lane_answer(p_lead uuid, p_field text, p_value text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v text := nullif(trim(p_value),'');
begin
 if coalesce(auth.role(),'')<>'service_role' and not coalesce((select private.is_manager()),false) then raise exception 'Manager access required'; end if;
 if p_field not in ('saved','pay','household','price','score','taxes','job','income') then raise exception 'Unknown answer'; end if;
 insert into private.program_lane_answers as t (lead_id,saved,pay,household,price,score,taxes,job,income,updated_by)
 values (p_lead, case when p_field='saved' then v end, case when p_field='pay' then v end, case when p_field='household' then v::int end, case when p_field='price' then v::numeric end, case when p_field='score' then v::int end,
  case when p_field='taxes' then v end, case when p_field='job' then v end, case when p_field='income' then v::numeric end, auth.uid())
 on conflict (lead_id) do update set saved=case when p_field='saved' then v else t.saved end, pay=case when p_field='pay' then v else t.pay end,
  household=case when p_field='household' then v::int else t.household end, price=case when p_field='price' then v::numeric else t.price end, score=case when p_field='score' then v::int else t.score end,
  taxes=case when p_field='taxes' then v else t.taxes end, job=case when p_field='job' then v else t.job end, income=case when p_field='income' then v::numeric else t.income end, updated_by=auth.uid(), updated_at=now();
 return (select r.row_data from private.program_lanes(p_lead,true) r);
end $$;
