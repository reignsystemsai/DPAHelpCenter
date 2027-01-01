-- PREPHUB and the website ask the DPA matrix directly. Buyers get amounts, never program names, and only money listed as open or limited.
create or replace function private.dpa_bring(p_rule text, p_price numeric) returns numeric
language sql immutable set search_path to '' as $$
 -- What the buyer puts in, from the program's own words. At least 1% of the price for the escrow deposit, plus $1,000 for the appraisal and inspection.
 select round(greatest(p_price*0.01,
  p_price/100*coalesce((select case when p_rule ~ '% or |%, ' then max(m[1]::numeric) else (array_agg(m[1]::numeric))[1] end from regexp_matches(coalesce(p_rule,''),'([0-9.]+)%','g') m),0),
  coalesce((select max(replace(m[1],',','')::numeric) from regexp_matches(coalesce(p_rule,''),'\$([0-9,]+)','g') m),0))+1000) $$;
revoke all on function private.dpa_bring(text,numeric) from public, anon, authenticated;

create or replace function private.dpa_funds(p_state text, p_zip text, p_city text, p_household integer, p_income numeric, p_price numeric, p_score integer, p_job boolean, p_dti numeric)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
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
 with r as materialized (select public.dpa_tool_search(z.zip,hh,p_income,p_price,null,town,prod,true,s,p_dti,null,false,coalesce(p_job,false)) j from unnest(array['FHA','Conventional']) prod),
 a as (select distinct on (e->>'slug') e->>'slug' slug, e->>'result' res, (e->>'est_max_amount')::numeric amt, case when p.area_type='state' then p.name else p.agency||' '||p.name end as name, p.funding_status fs, greatest(600,coalesce(p.min_credit,600)) c, p.opens_on, p.county, private.dpa_bring(p.buyer_contribution,p_price) need
   from r cross join lateral jsonb_array_elements(r.j->'programs') e join public.dpa_tool_programs p on p.slug=e->>'slug'
   where (e->>'est_max_amount') is not null and e->>'result' in ('POSSIBLE FIT','NO FUNDS NOW','NEED INFO')
   order by e->>'slug', array_position(array['POSSIBLE FIT','NO FUNDS NOW','NEED INFO'],e->>'result'), (e->>'est_max_amount')::numeric desc),
 ok as (select * from a where res='POSSIBLE FIT' and fs in ('open','limited')),
 two as (select (t->>'total')::numeric amt, greatest(x.c,y.c) c, greatest(x.need,y.need) need, x.fs='limited' or y.fs='limited' low
   from r cross join lateral jsonb_array_elements(r.j->'stacks') t join ok x on x.slug=t->'slugs'->>0 join ok y on y.slug=t->'slugs'->>1
   where t->>'status'='YES' and not (t->>'later')::boolean and t->>'total' is not null order by 1 desc limit 1),
 fit as (select distinct on (amt) * from (select amt,c,need,fs='limited' low,false two from ok union all select amt,c,need,low,true from two) q order by amt, c, need)
 select jsonb_build_object(
  'fit',coalesce((select jsonb_agg(jsonb_build_object('amt',amt,'c',c,'need',need,'low',low,'two',two) order by amt desc) from fit),'[]'),
  'soon',coalesce((select jsonb_agg(jsonb_build_object('amt',amt,'c',c,'on',opens_on,'co',county) order by opens_on) from a where res='NO FUNDS NOW' and opens_on>day),'[]'),
  'unk',coalesce((select jsonb_agg(jsonb_build_object('name',name,'amt',amt) order by amt desc) from a where fs='unknown' and res<>'NO FUNDS NOW' and c<=coalesce(p_score,0)),'[]'),
  'city',coalesce(town,z.city),'county',z.county,'fha_limit',lim) into out;
 if coalesce(p_job,false) then
  select jsonb_build_object('left',amount_left,'all',amount_total,'asof',as_of) into hero from public.dpa_tool_funding_history h
   join public.dpa_tool_programs p on p.slug=h.program_slug and p.funding_status='limited' where h.program_slug='fl-hometown' order by as_of desc limit 1;
  out := out || jsonb_build_object('hero',hero);
 end if;
 return out;
end $$;
revoke all on function private.dpa_funds(text,text,text,integer,numeric,numeric,integer,boolean,numeric) from public, anon, authenticated;

-- The website result. Amounts only.
create or replace function public.dpa_my_funds(p_state text, p_zip text, p_city text, p_household integer, p_income numeric, p_price numeric, p_score integer, p_job boolean default false)
returns jsonb language sql stable security definer set search_path to '' as $$
 select private.dpa_funds(p_state,p_zip,p_city,p_household,p_income,p_price,p_score,p_job,null) - 'unk' $$;
revoke all on function public.dpa_my_funds(text,text,text,integer,numeric,numeric,integer,boolean) from public;
grant execute on function public.dpa_my_funds(text,text,text,integer,numeric,numeric,integer,boolean) to anon, authenticated, service_role;

-- PREPHUB. The signed-in client's own record, with the numbers their documents show. Tells Doug once when money they fit is not confirmed.
create or replace function public.prephub_my_funds(p_lead text, p_income numeric default null, p_price numeric default null, p_score integer default null, p_dti numeric default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare l public.prephub_leads; f jsonb; a jsonb; st text; n int;
begin
 select * into l from public.prephub_leads x where x.user_id=(select auth.uid()) and (p_lead is null or x.lead_id=p_lead) order by x.created_at desc limit 1;
 if l.id is null then return null; end if;
 a := coalesce(l.assessment,'{}'::jsonb);
 st := case when upper(coalesce(a->>'state','')) in ('GA','GEORGIA') or left(coalesce(l.zip,''),2) in ('30','31') or left(coalesce(l.zip,''),3)='398' then 'GA' else 'FL' end;
 f := private.dpa_funds(st,l.zip,l.city,case when a->>'household_size' ~ '^[1-9]' then left(a->>'household_size',1)::int end,
  coalesce(p_income,nullif(l.household_income,0)),coalesce(p_price,nullif(l.home_price,0)),coalesce(p_score,l.credit_score),coalesce(a->>'hometown_job','')='true',p_dti);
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
 return f - 'unk';
end $$;
revoke all on function public.prephub_my_funds(text,numeric,numeric,integer,numeric) from public, anon;
grant execute on function public.prephub_my_funds(text,numeric,numeric,integer,numeric) to authenticated, service_role;

-- "I'm ready. Send my file." Opens their loan application and tells Doug, once every document is in.
create or replace function public.prephub_send_file(p_lead text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare l public.prephub_leads; f jsonb; missing text;
begin
 select * into l from public.prephub_leads x where x.user_id=(select auth.uid()) and x.lead_id=p_lead limit 1;
 if l.id is null then raise exception 'PREPHUB plan not found for this account'; end if;
 f := private.prephub_file(l.id);
 select string_agg(i->>'label',', ') into missing from jsonb_array_elements(f->'items') i where (i->>'step')::int=5 and not (i->>'done')::boolean
  -- One file can hold several pay stubs or both months, so anything saved for these counts. The reviewer checks the pages.
  and not exists(select 1 from public.prephub_documents d where d.lead_id=l.id and d.state='saved' and d.category=case i->>'k' when 'pay' then 'pay' when 'w2' then 'w2' when 'bank' then 'bank' end);
 if missing is not null then return jsonb_build_object('ok',false,'missing',missing); end if;
 insert into public.prephub_application_access(lead_id,user_id) values (l.id,l.user_id) on conflict do nothing;
 begin
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status) values ('dpa-ready-file:'||l.id,'hot_lead','PREPHUB',
   left(btrim(concat_ws(' ',l.first_name,l.last_name))||' sent a complete file. Score '||coalesce(l.credit_score::text,'?')||', readiness '||coalesce(l.current_readiness_score,0)||'%.',240),
   'Review the documents, then go over the next step.','logged') on conflict (event_key) do nothing;
 exception when others then raise warning 'File alert skipped: %', sqlerrm; end;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.prephub_send_file(text) from public, anon;
grant execute on function public.prephub_send_file(text) to authenticated, service_role;
