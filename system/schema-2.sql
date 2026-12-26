-- FT Homebuyers, part two: home feeds, shared documents, messages, realtor logins and the listing-office step.
alter table ft_settings add agreement_version text, add agreement_text text, add agreement_pay text, add review_hash text;
alter table ft_agents add role text not null default 'agent' check (role in ('agent','owner','loan','credit','tax','insurance','title','inspector')), add company text, add website text, add created_at timestamptz not null default now(),
  add login_hash text, add login_expires timestamptz, add login_sent timestamptz, add login_tries smallint not null default 0, add token_hash text unique, add token_expires timestamptz;
create unique index ft_agents_phone on ft_agents (phone) where phone is not null and not sample;
alter table ft_clients add shared text[] not null default '{pre_approval,buyer_agreement}', add signed_text text, add signed_pay text, add steps jsonb not null default '{}'; -- steps: {deposit:{done:date,due:date}}
alter table ft_showings drop constraint ft_showings_status_check, add constraint ft_showings_status_check check (status in ('pending','accepted','confirmed','declined','canceled')),
  add asked_at timestamptz not null default now(), add asked uuid[] not null default '{}';
drop index ft_showings_one;
create unique index ft_showings_one on ft_showings (agent_id, slot) where status in ('pending','accepted','confirmed');

-- One row per MLS. New cities and states are new rows, not new code. Keys stay in the vault.
create table ft_feeds (
  id text primary key check (id ~ '^[a-z0-9_]{2,30}$'), name text not null, state text not null check (state ~ '^[A-Z]{2}$'), provider text not null check (provider in ('bridge','trestle','mlsgrid')),
  dataset text not null default '', active boolean not null default false, visible boolean not null default false, disclaimer text, logo_url text,
  cursor timestamptz, skip integer not null default 0, next_url text, loading_since timestamptz, loaded_at timestamptz, synced_at timestamptz, error text, created_at timestamptz not null default now());
alter table ft_homes add feed_id text references ft_feeds(id) on delete cascade, add list_agent text, add list_phone text, add listing_id text, add seen_at timestamptz not null default now();
create index ft_homes_feed on ft_homes (feed_id, status, seen_at);
create index ft_homes_zip on ft_homes (zip) where status = 'Active';

create table ft_documents (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references ft_clients(id) on delete cascade, kind text not null check (kind in ('pre_approval','purchase_contract')),
  filename text not null, path text not null, mime text not null, size integer not null, added_by text not null, saved_at timestamptz, created_at timestamptz not null default now());
create index ft_documents_client on ft_documents (client_id, kind, saved_at desc);
create table ft_messages (
  id bigint generated always as identity primary key, client_id uuid not null references ft_clients(id) on delete cascade, agent_id uuid not null references ft_agents(id) on delete cascade,
  sender text not null check (sender in ('client','agent')), body text not null check (length(body) between 1 and 1000), created_at timestamptz not null default now());
create index ft_messages_client on ft_messages (client_id, id);
create index ft_messages_agent on ft_messages (agent_id);
alter table ft_feeds enable row level security; alter table ft_documents enable row level security; alter table ft_messages enable row level security;
revoke all on ft_feeds, ft_documents, ft_messages from anon, authenticated;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('ft-documents','ft-documents',false,26214400,array['application/pdf','image/jpeg','image/png']);

-- The buyer's team beyond the realtor. The buyer picks, and can use anyone they like.
create table ft_team (client_id uuid not null references ft_clients(id) on delete cascade, role text not null check (role in ('insurance','title','inspector','credit','tax')), pro_id uuid not null references ft_agents(id) on delete cascade,
  status text not null default 'new' check (status in ('new','working','done')), chosen_at timestamptz not null default now(), primary key (client_id, role));
create index ft_team_pro on ft_team (pro_id);
alter table ft_team enable row level security; revoke all on ft_team from anon, authenticated;
-- Where the loan and credit engines have this buyer. Read only, and no engine names come out.
create function ft_engines(p_lead uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('approved', m.approved_at is not null, 'loan', m.lead_id is not null, 'loan_working', m.talked_at is not null or m.docs_at is not null,
    'credit_fix', coalesce(l.credit_score, (l.assessment->>'credit_score')::numeric, 640) < 640, 'credit_team', exists (select 1 from public.ws_hub_pool p where p.source_ref = l.id::text and p.industry = 'credit repair' and p.assigned_workspace is not null),
    'tax_fix', lower(coalesce(l.assessment->>'tax_returns_2yrs','yes')) in ('no','false'), 'ready', coalesce(l.current_readiness_score, l.initial_readiness_score))
  from public.prephub_leads l left join private.ml_clients m on m.lead_id = l.id where l.id = p_lead $$;
-- Buyers from this site or app whose loan officer marked them pre-approved and who have no code yet.
create function ft_approved() returns setof uuid language sql stable security definer set search_path = '' as $$
  select l.id from private.ml_clients m join public.prephub_leads l on l.id = m.lead_id where m.approved_at > now() - interval '30 days' and l.assessment->>'site' ilike '%homebuyers%'
    and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not exists (select 1 from public.ft_clients c where c.lead_id = l.id) limit 10 $$;
revoke all on function ft_engines(uuid), ft_approved() from public, anon, authenticated; grant execute on function ft_engines(uuid), ft_approved() to service_role;

-- Only realtors take turns now that partners share the same table.
create or replace function ft_assign(p_client uuid, p_switch boolean default false) returns uuid language plpgsql security definer set search_path = public as $$
declare c ft_clients; a uuid;
begin
  perform pg_advisory_xact_lock(hashtext('ft_assign'));
  select * into c from ft_clients where id = p_client for update;
  if c.id is null then return null; end if;
  if c.agent_id is not null and not p_switch then return c.agent_id; end if;
  select id into a from ft_agents where active and role = 'agent' and sample = c.sample and id is distinct from c.agent_id and not (id = any(c.past_agents))
    and (c.city is null or cardinality(cities) = 0 or exists (select 1 from unnest(cities) x where lower(x) = lower(c.city)))
    order by assigned_at nulls first, id limit 1;
  if a is null then return c.agent_id; end if;
  update ft_agents set assigned_at = clock_timestamp() where id = a;
  update ft_clients set agent_id = a, past_agents = case when c.agent_id is null then past_agents else past_agents || c.agent_id end where id = c.id;
  return a;
end $$;

-- Feed keys: written and read by the server only, and only names that start with ft_feed_.
create function ft_feed_key(p_id text) returns text language sql stable security definer set search_path = '' as $$ select decrypted_secret from vault.decrypted_secrets where name = 'ft_feed_' || p_id $$;
create function ft_feed_key_set(p_id text, p_key text) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid; begin select id into s from vault.secrets where name = 'ft_feed_' || p_id;
  if s is null then perform vault.create_secret(p_key, 'ft_feed_' || p_id); else perform vault.update_secret(s, p_key); end if; end $$;
create function ft_login_try(p_id uuid) returns boolean language sql security definer set search_path = public as $$
  with u as (update ft_agents set login_tries = login_tries + 1 where id = p_id and login_tries < 5 and login_expires > now() returning 1) select exists (select 1 from u) $$;
revoke all on function ft_feed_key(text), ft_feed_key_set(text, text), ft_login_try(uuid) from public, anon, authenticated;
grant execute on function ft_feed_key(text), ft_feed_key_set(text, text), ft_login_try(uuid) to service_role;

-- Every minute, but only when a feed or an unanswered showing needs it.
select cron.schedule('ft-homebuyers', '* * * * *', $$
  select net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/ft-homes', body := '{"action":"tick"}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), timeout_milliseconds := 55000)
  where exists (select 1 from public.ft_feeds where active and (loading_since is not null or loaded_at is null or synced_at is null or synced_at < now() - interval '10 minutes'))
     or exists (select 1 from public.ft_showings where status = 'pending' and asked_at < now() - interval '3 hours')
     or (exists (select 1 from public.ft_settings where live) and exists (select 1 from public.ft_approved())) $$);

-- The preview's made-up partners.
insert into ft_agents (sample, role, first_name, last_name, company, phone) values
 (true,'insurance','Ivy','Sample','Sample Home Insurance','3055550121'),(true,'insurance','Omar','Sample','Example Insurance Office','3055550122'),(true,'title','Nina','Sample','Sample Title','3055550123'),(true,'title','Cole','Sample','Example Title Office','3055550124'),
 (true,'inspector','Reza','Sample','Sample Home Inspections','3055550125'),(true,'inspector','June','Sample','Example Inspections','3055550126'),(true,'credit','Kim','Sample','Sample Credit Help','3055550127'),(true,'tax','Troy','Sample','Sample Tax Office','3055550128');
