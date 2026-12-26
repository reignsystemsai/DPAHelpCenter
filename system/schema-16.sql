-- Three home inspectors and three home insurance companies, ready to pick. They are public businesses, not members: we never text them or share a buyer's number when one is picked.
alter table public.ft_agents add column listed boolean not null default false, add column areas text, add column online_url text;
insert into public.ft_agents (role, first_name, last_name, company, phone, website, online_url, areas, license, listed, created_at) values
 ('inspector','Front','Desk','Truview Inspections','3059083835','https://www.truviewinspections.com/','https://goisn.net/truviewinspections/online-scheduler/a60ac7a4-65c4-5205-99c4-52c3e5f37002','Miami to Orlando and in between','HI7112',true,'2026-01-01T00:00:01Z'),
 ('inspector','Front','Desk','Waypoint Property Inspection','8134868551','https://waypointinspection.com/','https://waypointinspection.com/schedule-online/','Tampa Bay, Central and South Florida',null,true,'2026-01-01T00:00:02Z'),
 ('inspector','Front','Desk','South Florida Inspectors','7868759745','https://www.southfloridainspectors.com/','https://southfloridainspectors.com/contact-us/','Miami-Dade, Broward, Palm Beach and the Keys',null,true,'2026-01-01T00:00:03Z'),
 ('insurance','Front','Desk','Goosehead Insurance','8004741377','https://www.goosehead.com/homeowners-insurance/home-insurance-florida','https://quotes.goosehead.com/','Compares many companies for you',null,true,'2026-01-01T00:00:01Z'),
 ('insurance','Front','Desk','Kin Insurance','8557170022','https://www.kin.com/home-insurance/florida/','https://welcome.kin.com/quote/start','All of Florida',null,true,'2026-01-01T00:00:02Z'),
 ('insurance','Front','Desk','Florida Peninsula Insurance','8772292244','https://www.floridapeninsula.com/','https://www.floridapeninsula.com/get-a-quote','Florida homes only',null,true,'2026-01-01T00:00:03Z');
update public.ft_agents set active = false where sample and role in ('inspector','insurance');
-- Daisy's calls to those companies. Only the owner can start one, and only after the buyer said yes.
create table public.ft_calls (id uuid primary key default gen_random_uuid(), client_id uuid references public.ft_clients(id) on delete set null, pro_id uuid references public.ft_agents(id) on delete set null, kind text not null check (kind in ('inspector','insurance')),
  buyer text not null, ask jsonb not null default '{}', practice text, status text not null default 'dialing' check (status in ('dialing','done','no_answer','failed')), result jsonb not null default '{}', transcript jsonb, sid text, created_at timestamptz not null default now(), ended_at timestamptz);
create index ft_calls_new on public.ft_calls (created_at desc); create index ft_calls_client on public.ft_calls (client_id); create index ft_calls_pro on public.ft_calls (pro_id);
alter table public.ft_calls enable row level security; revoke all on public.ft_calls from anon, authenticated; grant all on public.ft_calls to service_role;
create function public.ft_call_merge(p_id uuid, p jsonb) returns void language sql security definer set search_path = '' as $$ update public.ft_calls set result = result || p where id = p_id $$;
revoke all on function public.ft_call_merge(uuid, jsonb) from public, anon, authenticated; grant execute on function public.ft_call_merge(uuid, jsonb) to service_role;
-- Every document gets its real name, whose it is, and stays in the order a loan file is read.
create or replace function public.ft_loan_papers(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ws uuid;
begin
  select s.workspace_id into ws from public.ws_sessions s where s.token_hash = encode(sha256(convert_to(coalesce(p_token,''),'UTF8')),'hex') and s.expires_at > now();
  if ws is null or ws is distinct from private.ml_ws() then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'src', x.src, 'client', k.ws_lead_id, 'name', x.name, 'who', x.who, 'at', x.at) order by x.who nulls first, x.rank, x.name)
    from (
      select d.id, 'home' src, c.lead_id, coalesce(d.label, 'Purchase contract') name, null::text who, d.lender_at at, case when d.kind = 'other' then 9 else 0 end rank
        from public.ft_documents d join public.ft_clients c on c.id = d.client_id and not c.sample
        where d.lender_at is not null and d.saved_at is not null
          and (d.kind = 'other' or not exists (select 1 from public.ft_documents n where n.client_id = d.client_id and n.kind = d.kind and n.saved_at > d.saved_at))
      union all
      select d.id, 'prep', d.lead_id, t.name, nullif(btrim(concat_ws(' ', w.p->>'name', w.p->>'lastName')), ''), s.at, array_position(array['identity','pay','w2','tax','contract','bank','business','benefit','other'], d.category)
        from (select q.user_id, i id, max(q.sent_at) at from public.prephub_document_packets q cross join unnest(q.document_ids) i where q.state = 'sent' and q.recipient = 'info@dpahelpcenter.com' group by 1, 2) s
        join public.prephub_documents d on d.id = s.id and d.user_id = s.user_id and d.state = 'saved'
        cross join lateral (select case d.category when 'identity' then 'Photo ID' when 'pay' then 'Pay stub' when 'w2' then 'W-2' when 'tax' then 'tax return' when 'bank' then 'Bank statement' when 'contract' then '1099' when 'business' then 'Business record' when 'benefit' then 'Benefit letter' else 'Additional document' end base, btrim(coalesce(d.period_label, '')) l) b
        cross join lateral (select case when b.l = '' then upper(left(b.base,1)) || substr(b.base,2) when b.l ~* '^(document|statement|pay stub) \d+$' then b.base || ' ' || substring(b.l from '\d+$') when d.category in ('w2','tax','contract') and b.l ~ '^\d{4}$' then b.l || ' ' || b.base when d.category = 'business' then b.l else upper(left(b.base,1)) || substr(b.base,2) || ', ' || b.l end name) t
        left join lateral (select p from public.prephub_document_workspaces z cross join jsonb_array_elements(z.content->'people') p where z.user_id = d.user_id and p->>'id' = d.person_id::text limit 1) w on true
    ) x join private.ml_clients k on k.lead_id = x.lead_id and not k.with_credit_team), '[]'::jsonb);
end $$;
