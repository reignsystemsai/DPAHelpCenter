-- Answers a manager picks on Program Tracks. Kept apart from the lead record, so saving one can't set off a text, call or email.
create table if not exists private.program_lane_answers (
 lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
 saved text check (saved in ('0','2500-5000','5000-10000','10000-15000','15000-20000','20000-30000','30000-50000','50000+')),
 pay text check (pay in ('w2','1099','both')), household int check (household between 1 and 8), price numeric check (price between 50000 and 2000000), score int check (score between 300 and 850),
 updated_by uuid, updated_at timestamptz not null default now());
alter table private.program_lane_answers enable row level security;
revoke all on private.program_lane_answers from public, anon, authenticated;

create or replace function public.program_lane_answer(p_lead uuid, p_field text, p_value text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v text := nullif(trim(p_value),'');
begin
 if coalesce(auth.role(),'')<>'service_role' and not coalesce((select private.is_manager()),false) then raise exception 'Manager access required'; end if;
 if p_field not in ('saved','pay','household','price','score') then raise exception 'Unknown answer'; end if;
 insert into private.program_lane_answers as t (lead_id,saved,pay,household,price,score,updated_by)
 values (p_lead, case when p_field='saved' then v end, case when p_field='pay' then v end, case when p_field='household' then v::int end, case when p_field='price' then v::numeric end, case when p_field='score' then v::int end, auth.uid())
 on conflict (lead_id) do update set saved=case when p_field='saved' then v else t.saved end, pay=case when p_field='pay' then v else t.pay end,
  household=case when p_field='household' then v::int else t.household end, price=case when p_field='price' then v::numeric else t.price end, score=case when p_field='score' then v::int else t.score end, updated_by=auth.uid(), updated_at=now();
 return (select r.row_data from private.program_lanes(p_lead,true) r);
end $$;
revoke all on function public.program_lane_answer(uuid,text,text) from public, anon;
grant execute on function public.program_lane_answer(uuid,text,text) to authenticated, service_role;

-- The same sort, using those answers first.
create or replace function private.program_lanes(p_lead uuid default null, p_tests boolean default false)
returns table(id uuid, lane text, bucket text, blocks text[], row_data jsonb)
language sql stable security definer set search_path to '' as $$
with raw as materialized (
 select l.*, o.archived_at, coalesce(l.assessment,'{}'::jsonb) a, public.ws_is_test_lead(l.lead_id,l.email,l.assessment) test,
  row_number() over (partition by lower(coalesce(nullif(l.email,''),l.id::text)) order by (o.archived_at is null) desc, l.created_at desc) rn, w.saved w_saved, w.pay w_pay, w.household w_hh, w.price w_price, w.score w_score
 from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id left join private.program_lane_answers w on w.lead_id=l.id
 where o.deleted_at is null and o.purging_at is null and (p_lead is null or l.id=p_lead)
), f as materialized (
 select r.*, z.zip z, left(r.zip,5) zip5,
  (select c from unnest(z.cities) c where lower(regexp_replace(c,'[^A-Za-z]','','g'))=lower(regexp_replace(coalesce(r.city,''),'[^A-Za-z]','','g')) limit 1) as mcity,
  coalesce(r.w_score,greatest(coalesce(r.credit_score,0)::int, coalesce((select max(d.score) from public.ws_dpa_ready d where d.dpa_lead_ref=r.id::text and d.retracted_at is null),0))) cs,
  nullif(r.household_income,0)::numeric inc, coalesce(r.w_price,nullif(r.home_price,0))::numeric price,
  coalesce(r.w_hh,case when a->>'household_size' ~ '^[1-9]' then least((a->>'household_size')::int,8) end) hh,
  coalesce(r.w_saved,nullif(a->>'savings_range','')) saved, coalesce(r.w_pay,nullif(a->>'pay_type','')) pay, coalesce(a->>'hometown_job','')='true' job,
  coalesce(r.current_readiness_score,0)>=100 or lower(coalesce(a->>'job_history_2yrs','')) in ('yes','true') or coalesce(r.employment_history,'') ~* '^(employed_2|employed past two|switched|recent_college|yes)' work_ok,
  coalesce(r.current_readiness_score,0)>=100 or lower(coalesce(a->>'tax_returns_2yrs','')) in ('yes','true') or coalesce(r.tax_return_history,'') ~* '(2.?_?years|^yes)'
   or exists(select 1 from public.ft_fixes x where x.lead_id=r.id and x.kind='tax' and x.undone_at is null) tax_ok
 from raw r left join lateral (select y.* from public.dpa_tool_zips y where y.zip=left(r.zip,5) or (coalesce(r.city,'')<>'' and left(r.zip,2) in ('32','33','34') and exists(select 1 from unnest(y.cities) c where lower(regexp_replace(c,'[^A-Za-z]','','g'))=lower(regexp_replace(r.city,'[^A-Za-z]','','g')))) order by y.zip=left(r.zip,5) desc, y.zip limit 1) z on true where rn=1 and (p_tests or not test)
), s as materialized (
 select f.*, case when zip5 ~ '^[0-9]{5}$' and zip5 !~ '^3[234]' then 'area' when cs>=660 then '660' when cs>=640 then '640' when cs>=600 then '600' when cs>=580 then '580' when cs=0 and a->>'credit_score'='0' then 'unsure' else 'credit' end lane,
  case saved when '0' then 0 when '2500-5000' then 5000 when '5000-10000' then 10000 when '10000-15000' then 15000 when '15000-20000' then 20000
   when '20000-30000' then 30000 when '30000-50000' then 50000 when '50000+' then 1e9 when '20000+' then 1e9 end::numeric top
 from f
), p as materialized (
 select s.*, case when cs>=600 and z is not null and price between 50000 and 2000000 and inc is not null then (
   select jsonb_agg(q order by (q->>'later')::boolean, (q->>'amount')::numeric desc nulls last) from (
    select distinct on (e->>'slug') jsonb_build_object('slug',e->>'slug','name',e->>'program','agency',e->>'agency','amount',(e->>'est_max_amount')::numeric,'later',e->>'result'='NO FUNDS NOW',
     'opens_on',g.opens_on,'funding',e->>'funding_status','no_cap',g.no_income_cap,'bond',g.is_bond,'where',g.area_type) q
    from unnest(array['FHA','Conventional']) prod cross join lateral jsonb_array_elements(public.dpa_tool_search(s.z,coalesce(s.hh,1),s.inc,s.price,null,s.mcity,prod,true,s.cs,null,null,false,s.job)->'programs') e
    join public.dpa_tool_programs g on g.slug=e->>'slug'
    where e->>'result' in ('POSSIBLE FIT','NO FUNDS NOW') and g.rules_loaded and g.slug<>'uwm-national' order by e->>'slug', e->>'result' desc) k) end progs
 from s
), n as materialized (
 select p.*, (select count(*) from jsonb_array_elements(coalesce(progs,'[]')) x where not (x->>'later')::boolean)::int fit,
  coalesce((select bool_and(coalesce((x->>'no_cap')::boolean,false)) from jsonb_array_elements(coalesce(progs,'[]')) x where not (x->>'later')::boolean),false) only_open,
  pay='1099' and work_ok and not tax_ok and cs>=660 and price*0.9>=100000 bank from p
), m as materialized (
 select n.*, case when bank then 0.1 when lane='580' then 0.035 else 0.01 end*price+1000 need from n
), b as materialized (
 select m.*, array_remove(array[
   case when lane='area' then 'area' end, case when lane='unsure' then 'score' when cs<580 then 'credit' end,
   case when lane<>'area' and (z is null or price is null or inc is null) then 'info' end,
   case when not tax_ok and not coalesce(bank,false) then 'taxes' end,
   case when not work_ok then 'job' end,
   case when inc<60000 then 'income' end,
   case when cs>=600 and z is not null and price is not null and inc is not null and fit=0 and not coalesce(bank,false) then 'none' end,
   case when price>inc*4.5 or (lane='580' and price*0.965>541287) then 'price' end,
   case when saved is null then 'ask' when top=0 or need-top>=5000 or (lane='580' and top<=5000) then 'savings' end],null) blocks
 from m
)
select b.id, b.lane, coalesce(b.blocks[1],'cherry'), b.blocks, jsonb_build_object('id',b.id,'lane',b.lane,'track',case when b.lane in ('area','credit','unsure') then b.lane when b.lane='580' then 'fha' when b.bank then 'bank' else coalesce((select case when x->>'where'<>'state' then 'local' when (x->>'bond')::boolean then 'florida' else 'zero' end from jsonb_array_elements(coalesce(b.progs,'[]')) x where not (x->>'later')::boolean order by (x->>'amount')::numeric desc nulls last limit 1),'zero') end,'bucket',coalesce(b.blocks[1],'cherry'),'blocks',b.blocks,
 'first',b.first_name,'last',b.last_name,'phone',b.phone,'email',b.email,'city',coalesce(b.mcity,b.city),'zip',b.zip5,'score',nullif(b.cs,0),'income',b.inc,'price',b.price,'fits_price',round(b.inc*4.5,-4),
 'saved',b.saved,'need',round(b.need),'gap',case when b.top is not null then greatest(0,round(b.need-b.top)) end,'pay',b.pay,'household',b.hh,'hero_job',b.job,'work_ok',b.work_ok,'tax_ok',b.tax_ok,'bank',coalesce(b.bank,false),
 'only_open',b.fit>0 and b.only_open,'fit',b.fit,'programs',coalesce(b.progs,'[]'::jsonb),'ready',coalesce(b.current_readiness_score,0),'archived',b.archived_at is not null,'test',b.test,'came',b.created_at,'source',b.a->>'source',
 'approved',exists(select 1 from public.lead_operations q where q.lead_id=b.id and q.preapproval_received) or exists(select 1 from private.ml_clients q where q.lead_id=b.id and q.approved_at is not null),
 'app',(select case when bool_or(x.submitted_at is not null) then 'submitted' when count(*)>0 then 'started' end from public.prephub_applications x where x.lead_id=b.id),
 'last_call',(select max(c.occurred_at) from public.lead_communications c where c.lead_id=b.id and c.channel in ('call','voice') and c.direction='outbound'))
from b $$;
