-- One rule for who is ready, on the website, in PREPHUB and on Program Tracks.
-- 1. Each amount now carries that program's own debt limit (d) and savings limit (a), so nobody is told yes when that program would say no.
-- 2. Program Tracks uses the same rule as the client sees: confirmed money, the program's own marks, and that program's own debt limit from the matrix (57%, the FHA limit, when the matrix has none).
--    Savings ranges count from the low end. $70,000 is PREPHUB's mark for 100%, not a rule for other programs, so it no longer keeps someone out of a program they're ready for.
-- 3. The PREPHUB score is five parts at 20%, so "almost ready" is 75 to 99, not exactly 75.
-- The house payment as a share of income: 7.25%, 3.5% down, mortgage insurance, taxes and home insurance. Same estimate as assets/program-score.js.
-- The website asks savings with a slider, so there is an exact amount. It counts only while the saved range still agrees with it (a range changed by hand in the Manager wins).
create or replace function private.saved_exact(a jsonb) returns numeric language sql immutable set search_path to '' as $f$
 select case when a->>'savings_range' = case when n<=0 then '0' when n<2500 then '1-2500' when n<5000 then '2500-5000' when n<10000 then '5000-10000' when n<15000 then '10000-15000' when n<20000 then '15000-20000' when n<30000 then '20000-30000' when n<50000 then '30000-50000' else '50000+' end then n end
 from (select case when a->>'savings_amount' ~ '^[0-9]{1,9}$' then (a->>'savings_amount')::numeric end n) q $f$;
revoke all on function private.saved_exact(jsonb) from public, anon, authenticated;
alter table private.program_lane_answers drop constraint if exists program_lane_answers_saved_check;
alter table private.program_lane_answers add constraint program_lane_answers_saved_check check (saved in ('0','1-2500','2500-5000','5000-10000','10000-15000','15000-20000','20000-30000','30000-50000','50000+'));
-- Same rule as before, with the exact amount when there is one.
create or replace function private.savings_hold(p_assessment jsonb) returns boolean language sql immutable set search_path to '' as $f$
 select coalesce(s.top = 0 and s.price * 0.01 + 1000 > 0 or s.price * 0.01 + 1000 - s.top >= 5000, false)
 from (select coalesce(case when p_assessment->>'savings_range'<>'50000+' then private.saved_exact(p_assessment) end, case p_assessment->>'savings_range' when '0' then 0 when '1-2500' then 2500 when '2500-5000' then 5000 when '5000-10000' then 10000 when '10000-15000' then 15000 when '15000-20000' then 20000
   when '20000-30000' then 30000 when '30000-50000' then 50000 when '50000+' then 1e12 end)::numeric as top,
  case when p_assessment->>'home_price' ~ '^[0-9]+(\.[0-9]+)?$' then (p_assessment->>'home_price')::numeric else 0 end as price) s $f$;
create or replace function private.house_ratio(p_price numeric, p_income numeric) returns numeric language sql immutable set search_path to '' as $$
 select case when p_income>0 and p_price>0 then round(((p_price*0.965*1.0175)*(0.0725/12)/(1-power(1+0.0725/12,-360))+p_price*(0.965*0.0055+0.011+0.015)/12)/(p_income/12)*100) end $$;
revoke all on function private.house_ratio(numeric,numeric) from public, anon, authenticated;

create or replace FUNCTION private.dpa_funds(p_state text, p_zip text, p_city text, p_household integer, p_income numeric, p_price numeric, p_score integer, p_job boolean, p_dti numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare z record; town text; hh int := least(greatest(coalesce(p_household,1),1),8); s int := greatest(coalesce(p_score,0),640);
 day date := (now() at time zone 'America/New_York')::date; out jsonb; hero jsonb; lim numeric := 541287;
begin
 if p_income is null or p_price is null or p_price not between 50000 and 2000000 or p_income not between 0 and 1000000 then return null; end if;
 if p_state='GA' then -- Georgia: only the FHA zero down second mortgage is loaded.
  return jsonb_build_object('fit',case when p_price*0.965<=lim then jsonb_build_array(jsonb_build_object('amt',round(p_price*0.035),'c',600,'need',private.dpa_bring(null,p_price))) else '[]'::jsonb end,'soon','[]'::jsonb,'unk','[]'::jsonb,'fha_limit',lim);
 end if;
 select * into z from public.dpa_tool_zips where zip=left(p_zip,5);
 if not found then
  select y.* into z from public.dpa_tool_zips y where exists(select 1 from unnest(y.cities) x where lower(regexp_replace(x,'[^A-Za-z]','','g'))=lower(regexp_replace(coalesce(p_city,''),'[^A-Za-z]','','g'))) order by y.zip limit 1;
  if not found then return null; end if;
 end if;
 select x into town from unnest(z.cities) x where lower(regexp_replace(x,'[^A-Za-z]','','g'))=lower(regexp_replace(coalesce(p_city,''),'[^A-Za-z]','','g')) limit 1;
 select coalesce(k.fha_limit_1unit,lim) into lim from public.dpa_tool_counties k where k.county=z.county;
 with r as materialized (select public.dpa_tool_search(z.zip,hh,p_income,p_price,null,town,prod,true,s,null,null,false,coalesce(p_job,false)) j from unnest(array['FHA','Conventional']) prod),
 a as (select distinct on (e->>'slug') e->>'slug' slug, e->>'result' res, (e->>'est_max_amount')::numeric amt, case when p.area_type='state' then p.name else p.agency||' '||p.name end as name, p.funding_status fs, greatest(600,coalesce(p.min_credit,600)) c, p.opens_on, p.county, private.dpa_bring(p.buyer_contribution,p_price) need, p.max_dti d, p.max_assets a
   from r cross join lateral jsonb_array_elements(r.j->'programs') e join public.dpa_tool_programs p on p.slug=e->>'slug'
   where (e->>'est_max_amount') is not null and e->>'result' in ('POSSIBLE FIT','NO FUNDS NOW','NEED INFO')
   order by e->>'slug', array_position(array['POSSIBLE FIT','NO FUNDS NOW','NEED INFO'],e->>'result'), (e->>'est_max_amount')::numeric desc),
 ok as (select * from a where res='POSSIBLE FIT' and fs in ('open','limited') and not (slug='nhf-fha' and p_price*0.965>lim)),
 two as (select (t->>'total')::numeric amt, greatest(x.c,y.c) c, greatest(x.need,y.need) need, x.fs='limited' or y.fs='limited' low, least(x.d,y.d) d, least(x.a,y.a) a
   from r cross join lateral jsonb_array_elements(r.j->'stacks') t join ok x on x.slug=t->'slugs'->>0 join ok y on y.slug=t->'slugs'->>1
   where t->>'status'='YES' and not (t->>'later')::boolean and t->>'total' is not null order by 1 desc limit 1),
 fit as (select distinct on (amt,c,need,d,a) * from (select amt,c,need,fs='limited' low,false two,d,a from ok union all select amt,c,need,low,true,d,a from two) q order by amt, c, need, d, a)
 select jsonb_build_object(
  'fit',coalesce((select jsonb_agg(jsonb_build_object('amt',amt,'c',c,'need',need,'low',low,'two',two,'d',d,'a',a) order by amt desc) from fit),'[]'),
  'soon',coalesce((select jsonb_agg(jsonb_build_object('amt',amt,'c',c,'on',opens_on,'co',county) order by opens_on) from a where res='NO FUNDS NOW' and opens_on>day),'[]'),
  'unk',coalesce((select jsonb_agg(jsonb_build_object('name',name,'amt',amt) order by amt desc) from a where fs='unknown' and res<>'NO FUNDS NOW' and c<=coalesce(p_score,0)),'[]'),
  'city',coalesce(town,z.city),'county',z.county,'fha_limit',lim) into out;
 if coalesce(p_job,false) then
  select jsonb_build_object('left',amount_left,'all',amount_total,'asof',as_of) into hero from public.dpa_tool_funding_history h
   join public.dpa_tool_programs p on p.slug=h.program_slug and p.funding_status='limited' where h.program_slug='fl-hometown' order by as_of desc limit 1;
  out := out || jsonb_build_object('hero',hero);
 end if;
 return out;
end $function$;

create or replace FUNCTION private.dpa_near(p_county text, p_city text, p_household integer, p_income numeric, p_price numeric, p_score integer, p_job boolean, p_dti numeric)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with h as (select least(greatest(coalesce(p_household,1),1),8) hh, (now() at time zone 'America/New_York')::date d, (select z.zip from public.dpa_tool_zips z where z.county=p_county and p_city=any(z.cities) order by z.zip limit 1) zip),
p as (select g.*, coalesce(g.county,p_county) co, case when g.area_type='state' then case when g.slug='fl-hometown' then 'work' else 'lender' end else 'county' end k, t.zip, t.town
 from h cross join public.dpa_tool_programs g cross join lateral (select h.zip, p_city town where g.area_type='state' or g.county=p_county
  union all select y.zip, y.cities[1] from (select * from public.dpa_tool_zips y where y.county=g.county and g.county<>p_county order by y.zip limit 1) y) t
 where g.active and g.state='FL' and h.zip is not null and ((g.area_type='state' and g.slug in ('fl-hometown','nhf-fha','uwm-national') and g.funding_status in ('open','limited'))
  or (g.area_type in ('city','county') and g.county=p_county and g.funding_status in ('open','limited')) or (g.area_type='county' and g.opens_on>h.d))),
m as (select p.k, p.co, case when p.area_type='city' then p.city else '' end city, r.est_max_amount amt, greatest(600,coalesce(p.min_credit,600)) c, private.dpa_bring(p.buyer_contribution,p_price) need, p.max_dti d, p.max_assets a,
  coalesce((p.county_size_limits->p.co->>(case when h.hh<=2 then 0 else 1 end))::numeric,(p.county_income_limits->>p.co)::numeric,(p.custom_income_limits->>h.hh::text)::numeric,
   (select a.income_limit from public.dpa_tool_ami a where a.state=p.state and a.county=p.co and a.ami_pct=p.max_ami_pct and a.household_size=h.hh order by a.effective_date desc limit 1)) lim,
  case when r.result='NO FUNDS NOW' then p.opens_on end as on_, p.funding_status='limited' low
 from h cross join p cross join (values ('FHA'),('Conventional')) q(prod) cross join lateral public.dpa_tool_match(p.zip,h.hh,p_income,p_price,null,p.town,q.prod,true,greatest(coalesce(p_score,0),640),null,null,false,coalesce(p_job,false),null,false) r
 where r.slug=p.slug and not (p.slug='nhf-fha' and p_price*0.965>coalesce((select k.fha_limit_1unit from public.dpa_tool_counties k where k.county=p_county limit 1),541287)) and r.est_max_amount is not null and (r.result='POSSIBLE FIT' and p.funding_status in ('open','limited') or r.result='NO FUNDS NOW' and p.opens_on>h.d)),
one as (select distinct on (k,case when k='county' then co end) * from m order by k,case when k='county' then co end,(on_ is not null),amt desc)
select coalesce(jsonb_agg(jsonb_build_object('k',k,'co',co,'city',city,'amt',amt,'c',c,'need',need,'lim',lim,'on',coalesce(on_::text,''),'low',low,'d',d,'a',a) order by o),'[]'::jsonb)
from (select *, row_number() over (order by case when k='county' and on_ is null then 0 when k='county' then 1 when k='work' then 2 else 3 end, amt desc) o from one) x where o<=4 $function$;

create or replace FUNCTION private.program_lanes(p_lead uuid DEFAULT NULL::uuid, p_tests boolean DEFAULT false)
 RETURNS TABLE(id uuid, lane text, bucket text, blocks text[], row_data jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with raw as materialized (
 select l.*, o.archived_at, coalesce(l.assessment,'{}'::jsonb) a, public.ws_is_test_lead(l.lead_id,l.email,l.assessment) test,
  row_number() over (partition by lower(coalesce(nullif(l.email,''),l.id::text)) order by (o.archived_at is null) desc, l.created_at desc) rn, w.saved w_saved, w.pay w_pay, w.household w_hh, w.price w_price, w.score w_score, w.taxes w_taxes, w.job w_job, w.income w_income
 from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id left join private.program_lane_answers w on w.lead_id=l.id
 where o.deleted_at is null and o.purging_at is null and (p_lead is null or l.id=p_lead)
), f as materialized (
 select r.*, z.zip z, z.county zco, left(r.zip,5) zip5,
  (select c from unnest(z.cities) c where lower(regexp_replace(c,'[^A-Za-z]','','g'))=lower(regexp_replace(coalesce(r.city,''),'[^A-Za-z]','','g')) limit 1) as mcity,
  coalesce(case when r.w_score=r.credit_score then r.w_score end,greatest(coalesce(r.credit_score,0)::int, coalesce((select max(d.score) from public.ws_dpa_ready d where d.dpa_lead_ref=r.id::text and d.retracted_at is null),0))) cs,
  (select private.lead_income(x) from public.prephub_leads x where x.id=r.id) inc, coalesce(nullif(r.home_price,0),r.w_price)::numeric price,
  coalesce(case when a->>'household_size' ~ '^[1-9]' then least((a->>'household_size')::int,8) end,r.w_hh) hh,
  coalesce(nullif(a->>'savings_range',''),r.w_saved) saved, coalesce(nullif(a->>'pay_type',''),r.w_pay) pay,
  exists(select 1 from public.preparation_tasks q where q.lead_id=r.id and q.completed and q.task_key='dti') inc_done, coalesce(a->>'hometown_job','')='true' job,
  exists(select 1 from public.preparation_tasks q where q.lead_id=r.id and q.completed and q.task_key='job') or case when r.w_job is not null then r.w_job='yes' else coalesce(r.current_readiness_score,0)>=100 or lower(coalesce(a->>'job_history_2yrs','')) in ('yes','true') or coalesce(r.employment_history,'') ~* '^(employed_2|employed past two|switched|recent_college|yes)' end work_ok,
  exists(select 1 from public.preparation_tasks q where q.lead_id=r.id and q.completed and q.task_key='taxes') or case when r.w_taxes is not null then r.w_taxes='yes' else coalesce(r.current_readiness_score,0)>=100 or lower(coalesce(a->>'tax_returns_2yrs','')) in ('yes','true') or coalesce(r.tax_return_history,'') ~* '(2.?_?years|^yes)'
   or exists(select 1 from public.ft_fixes x where x.lead_id=r.id and x.kind='tax' and x.undone_at is null) end tax_ok
 from raw r left join lateral (select y.* from public.dpa_tool_zips y where y.zip=left(r.zip,5) or (coalesce(r.city,'')<>'' and left(r.zip,2) in ('32','33','34') and exists(select 1 from unnest(y.cities) c where lower(regexp_replace(c,'[^A-Za-z]','','g'))=lower(regexp_replace(r.city,'[^A-Za-z]','','g')))) order by y.zip=left(r.zip,5) desc, y.zip limit 1) z on true where rn=1 and (p_tests or not test)
), s as materialized (
 select f.*, case when zip5 ~ '^[0-9]{5}$' and zip5 !~ '^3[234]' then 'area' when cs>=660 then '660' when cs>=640 then '640' when cs>=600 then '600' when cs>=580 then '580' when cs=0 and a->>'credit_score'='0' then 'unsure' else 'credit' end lane,
  coalesce(case when saved=a->>'savings_range' then private.saved_exact(a) end, case saved when '0' then 0 when '1-2500' then 0 when '2500-5000' then 2500 when '5000-10000' then 5000 when '10000-15000' then 10000 when '15000-20000' then 15000
   when '20000-30000' then 20000 when '20000+' then 20000 when '30000-50000' then 30000 when '50000+' then 50000 end)::numeric low
 from f
), p as materialized (
 select s.*, case when cs>=600 and z is not null and price between 50000 and 2000000 and inc is not null then (
   select jsonb_agg(q order by (q->>'later')::boolean, (q->>'amount')::numeric desc nulls last) from (
    select distinct on (e->>'slug') jsonb_build_object('slug',e->>'slug','name',e->>'program','agency',e->>'agency','amount',(e->>'est_max_amount')::numeric,'later',e->>'result'='NO FUNDS NOW',
     'opens_on',g.opens_on,'funding',e->>'funding_status','no_cap',g.no_income_cap,'bond',g.is_bond,'where',g.area_type,
     'miss',to_jsonb(array_remove(array[case when e->>'result'='NO FUNDS NOW' then 'wait' when g.funding_status not in ('open','limited') then 'confirm' end, case when not s.tax_ok then 'taxes' end, case when not s.work_ok then 'job' end,
      case when private.house_ratio(s.price,s.inc)>least(57,coalesce(g.max_dti,57)) or (g.slug='nhf-fha' and s.price*0.965>coalesce((select k.fha_limit_1unit from public.dpa_tool_counties k where k.county=s.zco limit 1),541287)) then 'price' end, case when s.saved is null then 'ask' when s.low<private.dpa_bring(g.buyer_contribution,s.price) then 'savings' end, case when s.low>g.max_assets then 'over' end],null)),
     'need',private.dpa_bring(g.buyer_contribution,s.price)) q
    from unnest(array['FHA','Conventional']) prod cross join lateral jsonb_array_elements(public.dpa_tool_search(s.z,coalesce(s.hh,1),s.inc,s.price,null,s.mcity,prod,true,s.cs,null,null,false,s.job)->'programs') e
    join public.dpa_tool_programs g on g.slug=e->>'slug'
    where e->>'result' in ('POSSIBLE FIT','NO FUNDS NOW') and g.rules_loaded and g.slug<>'uwm-national' order by e->>'slug', e->>'result' desc) k) end progs
 from s
), n as materialized (
 select p.*, (select count(*) from jsonb_array_elements(coalesce(progs,'[]')) x where not (x->>'later')::boolean)::int fit,
  coalesce((select bool_and(coalesce((x->>'no_cap')::boolean,false)) from jsonb_array_elements(coalesce(progs,'[]')) x where not (x->>'later')::boolean),false) only_open,
  coalesce((select jsonb_agg(x order by (x->>'amount')::numeric desc nulls last) from jsonb_array_elements(coalesce(progs,'[]')) x where x->'miss'='[]'::jsonb),'[]') ready_progs,
  pay='1099' and work_ok and not tax_ok and cs>=660 and price*0.9>=100000 bank from p
), m as materialized (
 select n.*, case when bank then 0.1 when lane='580' then 0.035 else 0.01 end*price+1000 need from n
), y as materialized (
 -- Ready means the same thing here, on the website and in PREPHUB: money we can confirm, and every one of that program's own marks is met.
 select m.*, coalesce(jsonb_array_length(ready_progs)>0 or (coalesce(bank,false) and inc>=private.income_floor() and price<=inc*4.5 and low>=need)
  or (lane in ('580','600','640','660') and work_ok and tax_ok and price*0.965<=541287 and private.house_ratio(price,inc)<=57 and low>=round(price*0.035)+1000),false) go from m
), b as materialized (
 select y.*, case when go then '{}'::text[] else coalesce(nullif(array_remove(array[
   case when lane='area' then 'area' end, case when lane='unsure' then 'score' when cs<580 then 'credit' end,
   case when lane<>'area' and (z is null or price is null or inc is null) then 'info' end,
   case when not tax_ok and not coalesce(bank,false) then 'taxes' end,
   case when not work_ok then 'job' end,
   case when coalesce(bank,false) and inc<private.income_floor() then 'income' end,
   case when cs>=600 and z is not null and price is not null and inc is not null and fit=0 and not coalesce(bank,false) then 'none' end,
   case when private.house_ratio(price,inc)>57 or (coalesce(bank,false) and price>inc*4.5) or (lane='580' and price*0.965>541287) then 'price' end,
   case when saved is null then 'ask' when low<need then 'savings' end],null),'{}'),array['none']) end blocks
 from y
)
select b.id, b.lane, coalesce(b.blocks[1],'cherry'), b.blocks, jsonb_build_object('id',b.id,'lane',b.lane,'track',case when b.lane in ('area','credit','unsure') then b.lane when b.lane='580' then 'fha' when b.bank then 'bank' else coalesce((select case when x->>'where'<>'state' then 'local' when (x->>'bond')::boolean then 'florida' else 'zero' end from jsonb_array_elements(coalesce(b.progs,'[]')) x where not (x->>'later')::boolean order by x->'miss'='[]'::jsonb desc, x->>'funding' in ('open','limited') desc, (x->>'amount')::numeric desc nulls last limit 1),case when b.go then 'fha' else 'zero' end) end,'bucket',coalesce(b.blocks[1],'cherry'),'blocks',b.blocks,
 'first',b.first_name,'last',b.last_name,'phone',b.phone,'email',b.email,'city',coalesce(b.mcity,b.city),'zip',b.zip5,'score',nullif(b.cs,0),'income',b.inc,'price',b.price,'fits_price',case when b.bank then floor(b.inc*4.5/10000)*10000 else floor(b.price*57/nullif(private.house_ratio(b.price,b.inc),0)/10000)*10000 end,
 'saved',b.saved,'have',case when b.saved=b.a->>'savings_range' then private.saved_exact(b.a) end,'need',round(b.need),'gap',case when b.low is not null and not b.go then greatest(0,round(b.need-b.low)) else 0 end,'ready_for',(select coalesce(jsonb_agg(x->>'slug'),'[]') from jsonb_array_elements(b.ready_progs) x),'pay',b.pay,'household',b.hh,'hero_job',b.job,'work_ok',b.work_ok,'tax_ok',b.tax_ok,'bank',coalesce(b.bank,false),
 'only_open',b.fit>0 and b.only_open,'fit',b.fit,'programs',coalesce(b.progs,'[]'::jsonb),'ready',coalesce(b.current_readiness_score,0),'archived',b.archived_at is not null,'test',b.test,'came',b.created_at,'source',b.a->>'source',
 'approved',exists(select 1 from public.lead_operations q where q.lead_id=b.id and q.preapproval_received) or exists(select 1 from private.ml_clients q where q.lead_id=b.id and q.approved_at is not null),
 'app',(select case when bool_or(x.submitted_at is not null) then 'submitted' when count(*)>0 then 'started' end from public.prephub_applications x where x.lead_id=b.id),
 'credit_ok',exists(select 1 from public.prephub_applications q where q.lead_id=b.id and q.submitted_at>='2026-12-28 18:00:00+00'),
 'last_call',(select max(c.occurred_at) from public.lead_communications c where c.lead_id=b.id and c.channel in ('call','voice') and c.direction='outbound'))
from b $function$;

create or replace FUNCTION public.prephub_claim_owner_cohort_intake_sms()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with eligible as (
    select l.id, l.first_name, l.current_readiness_score, l.nurture_state, l.next_section,
      l.assessment,r.slot_at,a.dpa_webinar,private.prephub_e164(l.phone) as destination
    from public.prephub_autopilot_snapshot l
    left join private.prephub_cohort_attempts r on l.lead_id=r.lead_key
    cross join public.prephub_autopilot_settings a
    where a.id and a.enabled and a.production_released and not a.paused
      and exists(select from private.prephub_sms_release where activated_at<=now())
      and private.prephub_owner_test_lead(l.id,'sms')
      and ((r.slot_at between now()-interval '2 hours' and now()+interval '10 minutes'
            and l.current_readiness_score=case r.sample_no when 1 then 100 else 75 end)
        or (r.lead_key is null and l.nurture_track in ('dpa','prephub')
            and (l.created_at>=now()-interval '2 hours'
              or exists(select from private.prephub_owner_test_sms_numbers n
                where n.phone=private.prephub_e164(l.phone)
                  and l.created_at between n.automatic_intake_from and n.automatic_intake_from+interval '10 minutes'
                  and l.created_at>=now()-interval '24 hours'))
            and not exists(select from private.prephub_sms_queue q where q.lead_id=l.id
              and q.event_key='owner-verified-ready:'||l.id and q.status in ('queued','working','sent','uncertain'))))
      and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
      and not exists(select from private.prephub_owner_test_sms_numbers n
        where n.phone=private.prephub_e164(l.phone) and l.created_at<n.automatic_intake_from)
      and not exists(select from private.prephub_sms_queue j where j.lead_id=l.id
        and j.event_key='dpa-journey:ready:'||l.id and j.status in ('working','sent','uncertain'))
      and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
  ), claimed as (
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,status,due_at,expires_at,attempted_at,is_test,context)
    select id,destination,'owner-cohort-intake:'||id,'manual','working',now(),now()+interval '15 minutes',now(),true,
      jsonb_build_object('owner_cohort_intake',true,'owner_test',true,'round',slot_at,'score',current_readiness_score)
    from eligible on conflict(event_key) do nothing returning id,lead_id,phone,kind,is_test,context
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'lead_id',q.lead_id,'phone',q.phone,'kind',q.kind,'is_test',q.is_test,
     'context',q.context,'first_name',e.first_name,'state',e.nurture_state,'score',e.current_readiness_score,
     'section',coalesce(e.next_section,case when e.current_readiness_score between 75 and 99 and e.slot_at is not null then 'taxes' end),
     'workshop_id',e.dpa_webinar)),'[]'::jsonb)
  from claimed q join eligible e on e.id=q.lead_id;
$function$;

create or replace FUNCTION public.prephub_audit_enqueue_steps()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  email_count integer;
  sms_count integer;
begin
  if not pg_try_advisory_xact_lock(59209181) then return '{"busy":true}'; end if;
  with candidates as (
    select l.id,l.next_section,l.current_readiness_score,l.first_name,l.nurture_track,
      coalesce(l.app_started,false) started,
      case when l.nurture_track='dpa' then
        case when l.app_started then 'Your application is still in progress. Use the application link to continue and check which documents are needed.'
        else 'You reached 100% readiness. If you are ready to continue, open your application and take the next step.' end
      else 'Your PREPHUB readiness is '||l.current_readiness_score||'%. '||
        case when last_section.task_key is not null then 'You last completed '||replace(last_section.task_key,'_',' ')||'. ' else '' end||
        'Your next section is '||replace(l.next_section,'_',' ')||'.' end as text,
      'next-step:'||l.id||':'||l.current_readiness_score||':'||coalesce(l.next_section,'dpa')||':'||
        coalesce(l.section_completed_at::text,l.dpa_entered_at::text,'begin')||':'||coalesce(l.app_started,false) as event_key
    from public.prephub_autopilot_snapshot l
    left join public.prephub_applications application on application.lead_id=l.id
    left join lateral (select task_key from public.preparation_tasks t where t.lead_id=l.id and t.completed
      order by t.completed_at desc nulls last limit 1) last_section on true
    where l.stop_reason is null and not coalesce(l.call_paused,false) and application.submitted_at is null
      and (l.current_readiness_score between 75 and 99 and l.next_section is not null
        or l.nurture_track='dpa' and now()>=coalesce(application.updated_at,l.dpa_entered_at,l.created_at)+interval '48 hours')
    order by (l.current_readiness_score between 75 and 99) desc,l.created_at
  ), email_jobs as (
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
    select event_key,id,'email','next_step',case when nurture_track='dpa' then 'Your DPA application next step'
      else 'Pick up your PREPHUB plan' end,text
    from candidates where public.prephub_audit_allowed_email(id)
      and not exists(select from public.prephub_audit_outbox o where o.lead_id=candidates.id and o.channel='email'
        and o.status in ('pending','sending','sent','needs_review') and o.created_at>now()-interval '24 hours')
      and not exists(select from public.lead_communications c where c.lead_id=candidates.id and c.channel='email'
        and c.direction='outbound' and c.occurred_at>now()-interval '24 hours')
    on conflict(event_key,channel) do nothing returning id
  ), sms_jobs as (
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,context)
    select c.id,private.prephub_e164(l.phone),c.event_key,'manual',now(),now()+interval '3 days',
      jsonb_build_object('body',c.text||' '||case when c.nurture_track='dpa' then 'https://www.dpahelpcenter.com/application/'
        else 'https://www.dpahelpcenter.com/prephub/' end,'audit_guard',true,'score',c.current_readiness_score,'section',c.next_section,'started',c.started)
    from candidates c join public.prephub_leads l on l.id=c.id
    where exists(select from private.prephub_sms_release where singleton and activated_at is not null)
      and public.prephub_audit_sms_spacing(c.id,private.prephub_e164(l.phone))
    on conflict (event_key) do nothing returning id
  )
  select (select count(*) from email_jobs),(select count(*) from sms_jobs) into email_count,sms_count;
  return jsonb_build_object('email_queued',email_count,'sms_queued',sms_count);
end;
$function$;

create or replace FUNCTION public.prephub_enqueue_released_score_email()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare email_count integer;
begin
  with candidates as (
    select l.id,l.next_section,l.current_readiness_score,l.first_name,l.nurture_track,
      coalesce(l.app_started,false) started, credit.pending as credit_pending,
      case when l.nurture_track='dpa' then
        case when l.app_started then 'Your application is still in progress. Use the application link to continue and check which documents are needed.'
        else 'You reached 100% readiness. If you are ready to continue, open your application and take the next step.' end
      else 'Your PREPHUB readiness is '||l.current_readiness_score||'%. '||
        case when last_section.task_key is not null then 'You last completed '||replace(last_section.task_key,'_',' ')||'. ' else '' end||
        'Your next section is '||replace(l.next_section,'_',' ')||'.' end as text,
      case when credit.pending then 'next-step:credit-application:'||l.id||':'||
        floor(extract(epoch from (now()-l.dpa_entered_at-interval '48 hours'))/604800)::text
      else 'next-step:'||l.id||':'||l.current_readiness_score||':'||coalesce(l.next_section,'dpa')||':'||
        coalesce(l.section_completed_at::text,l.dpa_entered_at::text,'begin')||':'||coalesce(l.app_started,false) end as event_key
    from public.prephub_autopilot_snapshot l
    left join public.prephub_applications application on application.lead_id=l.id
    cross join lateral (select private.prephub_credit_completed_at_handoff(l.id,l.dpa_entered_at)
      and private.prephub_credit_application_pending(l.id) as pending) credit
    left join lateral (select task_key from public.preparation_tasks t where t.lead_id=l.id and t.completed
      order by t.completed_at desc nulls last limit 1) last_section on true
    where l.stop_reason is null and not coalesce(l.call_paused,false) and application.submitted_at is null
      and l.nurture_track='dpa'
      and not coalesce((select private.savings_hold(h.assessment) from public.prephub_leads h where h.id=l.id),false)
      and not coalesce((select private.under_income(h) from public.prephub_leads h where h.id=l.id),false)
      and now()>=coalesce(application.updated_at,l.dpa_entered_at,l.created_at)+interval '48 hours'
    order by (l.current_readiness_score between 75 and 99) desc,l.created_at
  ), email_jobs as (
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
    select event_key,id,'email','next_step','Your DPA application next step',text
    from candidates where exists(select from public.prephub_autopilot_settings settings
      where settings.id and not settings.paused and settings.enabled
        and (settings.pilot_lead_id is null or settings.pilot_lead_id=candidates.id))
      and public.prephub_audit_consent_email_allowed(id)
      and not public.prephub_access_priority_pending(id)
      and not exists(select from public.prephub_audit_outbox o where o.lead_id=candidates.id and o.channel='email'
        and o.status in ('pending','sending','sent','needs_review') and o.created_at>now()-interval '24 hours')
      and (not candidates.credit_pending or not exists(
      select 1 from public.prephub_audit_outbox o
      where o.lead_id=candidates.id and o.event_key like 'next-step:credit-application:%'
        and (o.status in ('pending','sending') or
          o.status in ('sent','needs_review') and coalesce(o.sent_at,o.created_at)>now()-interval '7 days')))
      and not exists(select from public.lead_communications c where c.lead_id=candidates.id and c.channel='email'
        and c.direction='outbound' and c.occurred_at>now()-interval '24 hours')
    on conflict(event_key,channel) do nothing returning id
  )
  select count(*) into email_count from email_jobs;
  return email_count;
end;
$function$;
