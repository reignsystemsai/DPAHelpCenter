-- Share a PREPHUB: the person they're buying with works on it too, and their realtor can follow along.
-- Everyone has their own login. The client decides who is on it and can take anyone off at any time.
create table public.prephub_shares (
 id uuid primary key default gen_random_uuid(),
 lead_id uuid not null references public.prephub_leads(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 role text not null check (role in ('co','agent')),
 see text not null default 'score' check (see in ('score','docs')),
 name text not null check (length(name) between 1 and 60),
 email text not null check (email=lower(email) and length(email)<=254),
 status text not null default 'invited' check (status in ('invited','on','off')),
 member_id uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), sent_at timestamptz, accepted_at timestamptz, ended_at timestamptz);
create unique index prephub_shares_one on public.prephub_shares(lead_id,role) where status<>'off';
create index prephub_shares_member on public.prephub_shares(member_id) where status='on';
create index prephub_shares_email on public.prephub_shares(email) where status='invited';
create table public.prephub_profiles (user_id uuid primary key references auth.users(id) on delete cascade,
 photo text check (photo is null or (length(photo)<=90000 and photo like 'data:image/jpeg;base64,%')), updated_at timestamptz not null default now());
-- Only the server reads and writes these. Nobody can list invites or change their own role from a browser.
alter table public.prephub_shares enable row level security;
alter table public.prephub_profiles enable row level security;
revoke all on public.prephub_shares, public.prephub_profiles from public, anon, authenticated;
grant all on public.prephub_shares, public.prephub_profiles to service_role;

create or replace function private.prephub_works_on(p_lead uuid) returns boolean
language sql stable security definer set search_path to '' as $$
 select exists(select 1 from public.prephub_shares s where s.lead_id=p_lead and s.member_id=(select auth.uid()) and s.role='co' and s.status='on') $$;
revoke all on function private.prephub_works_on(uuid) from public, anon, authenticated;

create or replace function public.prephub_my_funds(p_lead text, p_income numeric default null, p_price numeric default null, p_score integer default null, p_dti numeric default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare l public.prephub_leads; f jsonb; a jsonb; st text; n int; pr numeric;
begin
 select * into l from public.prephub_leads x where (x.user_id=(select auth.uid()) or (x.lead_id=p_lead and private.prephub_works_on(x.id))) and (p_lead is null or x.lead_id=p_lead) order by x.created_at desc limit 1;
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

create or replace function public.prephub_send_file(p_lead text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare l public.prephub_leads; f jsonb; missing text;
begin
 select * into l from public.prephub_leads x where (x.user_id=(select auth.uid()) or private.prephub_works_on(x.id)) and x.lead_id=p_lead limit 1;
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

create or replace function public.prephub_remove_report(p_id uuid) returns text
language sql security definer set search_path to '' as $$
 delete from public.prephub_credit_reports r where r.id=p_id and (r.user_id=(select auth.uid()) or private.prephub_works_on(r.lead_id)) returning r.storage_path $$;
