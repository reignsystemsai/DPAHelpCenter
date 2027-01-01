-- County cards, a safer reading of what buyers bring, and a guard so an old PREPHUB tab can't erase new saved work.
create or replace function private.dpa_bring(p_rule text, p_price numeric) returns numeric
language sql immutable set search_path to '' as $$
 -- At least 1% of the price for the escrow deposit, plus $1,000 for the appraisal and inspection. "80% AMI" and "above 120%" are income levels, not a down payment.
 select round(greatest(p_price*0.01,
  p_price/100*coalesce((select case when p_rule ~ '% or |%, ' then max(m[1]::numeric) else (array_agg(m[1]::numeric))[1] end from regexp_matches(regexp_replace(coalesce(p_rule,''),'(above|over|below|under) +[0-9.]+%','','gi'),'([0-9.]+)%(?! *AMI)','g') m),0),
  coalesce((select max(replace(m[1],',','')::numeric) from regexp_matches(coalesce(p_rule,''),'\$([0-9,]+)','g') m),0))+1000) $$;

-- Cards: their own county, a county with an opening date, Florida workers' money, and lender money. Never a program name.
create or replace function private.dpa_near(p_county text, p_city text, p_household integer, p_income numeric, p_price numeric, p_score integer, p_job boolean, p_dti numeric)
returns jsonb language sql stable security definer set search_path to '' as $$
with h as (select least(greatest(coalesce(p_household,1),1),8) hh, (now() at time zone 'America/New_York')::date d, (select z.zip from public.dpa_tool_zips z where z.county=p_county and p_city=any(z.cities) order by z.zip limit 1) zip),
p as (select g.*, coalesce(g.county,p_county) co, case when g.area_type='state' then case when g.slug='fl-hometown' then 'work' else 'lender' end else 'county' end k, t.zip, t.town
 from h cross join public.dpa_tool_programs g cross join lateral (select h.zip, p_city town where g.area_type='state' or g.county=p_county
  union all select y.zip, y.cities[1] from (select * from public.dpa_tool_zips y where y.county=g.county and g.county<>p_county order by y.zip limit 1) y) t
 where g.active and g.state='FL' and h.zip is not null and ((g.area_type='state' and g.slug in ('fl-hometown','nhf-fha','uwm-national') and g.funding_status in ('open','limited'))
  or (g.area_type in ('city','county') and g.county=p_county and g.funding_status in ('open','limited')) or (g.area_type='county' and g.opens_on>h.d))),
m as (select p.k, p.co, case when p.area_type='city' then p.city else '' end city, r.est_max_amount amt, greatest(600,coalesce(p.min_credit,600)) c, private.dpa_bring(p.buyer_contribution,p_price) need,
  coalesce((p.county_size_limits->p.co->>(case when h.hh<=2 then 0 else 1 end))::numeric,(p.county_income_limits->>p.co)::numeric,(p.custom_income_limits->>h.hh::text)::numeric,
   (select a.income_limit from public.dpa_tool_ami a where a.state=p.state and a.county=p.co and a.ami_pct=p.max_ami_pct and a.household_size=h.hh order by a.effective_date desc limit 1)) lim,
  case when r.result='NO FUNDS NOW' then p.opens_on end as on_, p.funding_status='limited' low
 from h cross join p cross join (values ('FHA'),('Conventional')) q(prod) cross join lateral public.dpa_tool_match(p.zip,h.hh,p_income,p_price,null,p.town,q.prod,true,greatest(coalesce(p_score,0),640),p_dti,null,false,coalesce(p_job,false),null,false) r
 where r.slug=p.slug and r.est_max_amount is not null and (r.result='POSSIBLE FIT' and p.funding_status in ('open','limited') or r.result='NO FUNDS NOW' and p.opens_on>h.d)),
one as (select distinct on (k,case when k='county' then co end) * from m order by k,case when k='county' then co end,(on_ is not null),amt desc)
select coalesce(jsonb_agg(jsonb_build_object('k',k,'co',co,'city',city,'amt',amt,'c',c,'need',need,'lim',lim,'on',coalesce(on_::text,''),'low',low) order by o),'[]'::jsonb)
from (select *, row_number() over (order by case when k='county' and on_ is null then 0 when k='county' then 1 when k='work' then 2 else 3 end, amt desc) o from one) x where o<=4 $$;
revoke all on function private.dpa_near(text,text,integer,numeric,numeric,integer,boolean,numeric) from public, anon, authenticated;

create or replace function public.dpa_my_funds(p_state text, p_zip text, p_city text, p_household integer, p_income numeric, p_price numeric, p_score integer, p_job boolean default false)
returns jsonb language sql stable security definer set search_path to '' as $$
 select f - 'unk' || jsonb_build_object('near',case when p_state='GA' or p_price not between 50000 and 2000000 then '[]'::jsonb else private.dpa_near(f->>'county',f->>'city',p_household,p_income,p_price,p_score,p_job,null) end)
 from private.dpa_funds(p_state,p_zip,p_city,p_household,p_income,p_price,p_score,p_job,null) f $$;

create or replace function public.prephub_my_funds(p_lead text, p_income numeric default null, p_price numeric default null, p_score integer default null, p_dti numeric default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare l public.prephub_leads; f jsonb; a jsonb; st text; n int; pr numeric;
begin
 select * into l from public.prephub_leads x where x.user_id=(select auth.uid()) and (p_lead is null or x.lead_id=p_lead) order by x.created_at desc limit 1;
 if l.id is null then return null; end if;
 a := coalesce(l.assessment,'{}'::jsonb);
 st := case when upper(coalesce(a->>'state','')) in ('GA','GEORGIA') or left(coalesce(l.zip,''),2) in ('30','31') or left(coalesce(l.zip,''),3)='398' then 'GA' else 'FL' end;
 -- The price they last picked in PREPHUB comes before the one from the website.
 pr := coalesce(p_price,(select case when w.content->'prephub2'->>'price' ~ '^[0-9][0-9,]{3,11}$' then replace(w.content->'prephub2'->>'price',',','')::numeric end from public.prephub_credit_workbooks w where w.lead_id=l.id limit 1),nullif(l.home_price,0));
 f := private.dpa_funds(st,l.zip,l.city,case when a->>'household_size' ~ '^[1-9]' then left(a->>'household_size',1)::int end,
  coalesce(p_income,nullif(l.household_income,0)),pr,coalesce(p_score,l.credit_score),coalesce(a->>'hometown_job','')='true',p_dti);
 if f is null then return null; end if;
 n := jsonb_array_length(f->'unk');
 if n>0 and not public.ws_is_test_lead(l.lead_id,l.email,l.assessment) then
  begin
   insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status) values ('dpa-unconfirmed:'||l.id,'approval_needed','DPA Programs',
    left(btrim(concat_ws(' ',l.first_name,l.last_name))||' in '||coalesce(f->>'city','Florida')||' may fit '||n||' more. Is the money there? '||
     (select string_agg(u->>'name'||' $'||to_char((u->>'amt')::numeric,'FM999,999'),', ') from (select u from jsonb_array_elements(f->'unk') u limit 3) q),240),
    'Confirm the money, then mark the program open in the Scenario Desk.','logged') on conflict (event_key) do nothing;
  exception when others then raise warning 'Unconfirmed money alert skipped: %', sqlerrm; end;
 end if;
n := coalesce(p_score,l.credit_score);
 f := f - 'unk' || jsonb_build_object('near',case when st='GA' then '[]'::jsonb else private.dpa_near(f->>'county',f->>'city',case when a->>'household_size' ~ '^[1-9]' then left(a->>'household_size',1)::int end,
  coalesce(p_income,nullif(l.household_income,0)),pr,n,coalesce(a->>'hometown_job','')='true',p_dti) end,'price',pr);
 -- The estimate shown next to the home price: money that's open now, for their score, and never a giant city amount.
 return f || jsonb_build_object('est',(select max((x->>'amt')::numeric) from jsonb_array_elements(f->'near') x where x->>'on'='' and (x->>'amt')::numeric<=50000 and (x->>'c')::int<=n));
end $$;

-- A bank statement added in Savings counts as their bank statement.
create or replace function public.prephub_send_file(p_lead text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare l public.prephub_leads; f jsonb; missing text;
begin
 select * into l from public.prephub_leads x where x.user_id=(select auth.uid()) and x.lead_id=p_lead limit 1;
 if l.id is null then raise exception 'PREPHUB plan not found for this account'; end if;
 f := private.prephub_file(l.id);
 select string_agg(i->>'label',', ') into missing from jsonb_array_elements(f->'items') i where (i->>'step')::int=5 and not (i->>'done')::boolean
  -- One file can hold several pay stubs or both months, so anything saved for these counts. The reviewer checks the pages.
  and not exists(select 1 from public.prephub_documents d where d.lead_id=l.id and d.state='saved' and (d.category=case i->>'k' when 'pay' then 'pay' when 'w2' then 'w2' when 'bank' then 'bank' end
   or (i->>'k'='bank' and d.category='deposit' and d.slot_id='deposit:1')));
 if missing is not null then return jsonb_build_object('ok',false,'missing',missing); end if;
 insert into public.prephub_application_access(lead_id,user_id) values (l.id,l.user_id) on conflict do nothing;
 begin
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status) values ('dpa-ready-file:'||l.id,'hot_lead','PREPHUB',
   left(btrim(concat_ws(' ',l.first_name,l.last_name))||' sent a complete file. Score '||coalesce(l.credit_score::text,'?')||', readiness '||coalesce(l.current_readiness_score,0)||'%.',240),
   'Review the documents, then go over the next step.','logged') on conflict (event_key) do nothing;
 exception when others then raise warning 'File alert skipped: %', sqlerrm; end;
 return jsonb_build_object('ok',true);
end $$;

-- A PREPHUB tab left open from before Dec 31 2026 saves the old layout. Keep the new work when that happens.
create or replace function private.prephub_keep_new_work() returns trigger
language plpgsql set search_path to '' as $$
begin
 if jsonb_exists(old.content,'prephub2') and not jsonb_exists(coalesce(new.content,'{}'::jsonb),'prephub2') then
  new.content := old.content; new.updated_at := old.updated_at;
 end if;
 return new;
end $$;
revoke all on function private.prephub_keep_new_work() from public, anon, authenticated;
drop trigger if exists a_prephub_keep_new_work on public.prephub_credit_workbooks;
create trigger a_prephub_keep_new_work before update of content on public.prephub_credit_workbooks for each row execute function private.prephub_keep_new_work();

-- Clients can delete a credit report they added by mistake: the record, what we read from it, and the file.
create or replace function public.prephub_remove_report(p_id uuid) returns text
language sql security definer set search_path to '' as $$
 delete from public.prephub_credit_reports r where r.id=p_id and r.user_id=(select auth.uid()) returning r.storage_path $$;
revoke all on function public.prephub_remove_report(uuid) from public, anon;
grant execute on function public.prephub_remove_report(uuid) to authenticated;
drop policy if exists "Delete own credit report files" on storage.objects;
create policy "Delete own credit report files" on storage.objects for delete to authenticated
 using (bucket_id='prephub-credit-reports' and (storage.foldername(name))[1]=(select auth.uid())::text);
