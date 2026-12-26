-- FT Homebuyers, part three: the wiring. FT is the front door; the Leves, PrepHub and DPA stay behind it.
-- RealtorLeve and TaxLeve members become the people buyers see. What happens here goes back to PrepHub, the loan side and their calendars.
alter table ft_agents add source_id uuid unique, add source text check (source in ('realtorleve','taxleve')), add shows boolean not null default false;
-- Finished tax work. One row per buyer; un-marking keeps the row and stamps it.
create table ft_fixes (lead_id uuid not null references prephub_leads(id) on delete cascade, kind text not null check (kind in ('tax')), by_name text, at timestamptz not null default now(), undone_at timestamptz, primary key (lead_id, kind));
alter table ft_fixes enable row level security; revoke all on ft_fixes from anon, authenticated;

-- A line on the buyer's PrepHub record, once per key.
create function private.ft_log(p_lead uuid, p_key text, p_line text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_lead is null then return; end if;
  insert into public.prephub_workflow_events (lead_id, event_key, event_type, data) values (p_lead, 'ft:' || p_key, 'ft_homebuyers', jsonb_build_object('line', p_line)) on conflict (event_key) do nothing;
  if found then insert into public.lead_notes (lead_id, body) values (p_lead, 'First-Time Homebuyers' || chr(10) || '• ' || p_line); end if;
end $$;

-- RealtorLeve and TaxLeve members, and a BDM's agents, show up here by themselves. A new person stays off until the owner turns them on,
-- because a realtor has to be licensed with this brokerage before buyers sign with them. Anyone whose membership ends is turned off.
create function private.ft_sync_people() returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; ph text;
begin
  for r in
    select w.id, case w.industry when 'tax' then 'tax' else 'agent' end as role, w.owner_name as full_name, w.contact_phone as phone, w.license_number as license, w.company, w.city,
      (select t.hours from public.ws_realtors t where t.member_workspace_id = w.id and t.active limit 1) as hours,
      w.status = 'active' and w.billing_status in ('trialing','active') and coalesce(w.seat_status, 'active') = 'active' and not exists (select 1 from public.ws_realtors t where t.member_workspace_id = w.id and t.on_hold) as ok
    from public.ws_workspaces w where w.industry in ('real estate','tax')
    union all
    select a.id, 'agent', a.name, a.phone, k.license, k.brokerage, k.city, null, a.active and w.status = 'active'
    from public.ws_agents a join public.ws_workspaces w on w.id = a.workspace_id and w.industry = 'bdm' left join lateral (select * from public.bdm_links b where b.agent_id = a.id order by b.created_at limit 1) k on true
  loop
    ph := right(regexp_replace(coalesce(r.phone, ''), '\D', '', 'g'), 10);
    if exists (select 1 from public.ft_agents where source_id = r.id) then
      update public.ft_agents set active = false where source_id = r.id and active and role <> 'owner' and not r.ok;
      update public.ft_agents set shows = false where source_id = r.id and role = 'owner' and not r.ok;
      continue;
    end if;
    continue when not r.ok or length(ph) <> 10 or btrim(coalesce(r.full_name, '')) = '';
    update public.ft_agents set source_id = r.id, source = case r.role when 'tax' then 'taxleve' else 'realtorleve' end, license = coalesce(license, r.license), hours = case when hours = '[]' and r.role = 'agent' then coalesce(r.hours, hours) else hours end where phone = ph and not sample and source_id is null;
    if found then continue; end if; continue when exists (select 1 from public.ft_agents where phone = ph and not sample);
    insert into public.ft_agents (role, first_name, last_name, company, phone, license, cities, hours, active, source_id, source) values (r.role, split_part(btrim(r.full_name), ' ', 1), coalesce(nullif(btrim(substr(btrim(r.full_name), length(split_part(btrim(r.full_name), ' ', 1)) + 1)), ''), ' '),
      r.company, ph, r.license, case when r.city is null or r.city ~* '^all cities$' then '{}' else array[r.city] end,
      case when r.role = 'tax' then '[]' else coalesce(r.hours, (select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '10:00', 'closes', '18:00')) from generate_series(1,6) d)) end, false, r.id, case r.role when 'tax' then 'taxleve' else 'realtorleve' end);
    n := n + 1;
  end loop; return n;
end $$;

-- When a linked realtor is already busy: their RealtorLeve bookings, days off, and for Doug his calls and standing blocks.
create function ft_busy(p_agent uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (select a.source_id src, r.id rid, r.kind, r.blocked from public.ft_agents a left join public.ws_realtors r on r.member_workspace_id = a.source_id and r.active where a.id = p_agent and a.source_id is not null and a.role in ('agent','owner')), b as (
    select x.slot s, x.slot + interval '1 hour' e from public.ws_realtor_bookings x join me on me.rid = x.realtor_id where x.canceled_at is null and x.status <> 'declined' and x.slot > now() - interval '2 hours'
    union all select x.starts_at, x.ends_at from public.ws_bookings x join me on x.workspace_id = me.src where x.status in ('booked','confirmed') and x.starts_at > now() - interval '2 hours'
    union all select d::timestamp at time zone 'America/New_York', (d::date + 1)::timestamp at time zone 'America/New_York' from me, jsonb_array_elements_text(coalesce(me.blocked, '[]')) d where d::date >= current_date - 1
    union all select x.slot, x.slot + case x.kind when 'showing' then interval '1 hour' else interval '30 minutes' end from private.doug_calendar_holds x, me where me.kind = 'doug' and x.slot > now() - interval '2 hours'
    union all select x.slot, x.slot + interval '30 minutes' from private.doug_live_bookings x, me where me.kind = 'doug' and x.completed_at is null and x.slot > now() - interval '2 hours'
    union all select x.starts_at, x.ends_at from public.ws_bookings x, me where me.kind = 'doug' and x.workspace_id = private.ml_ws() and x.status in ('booked','confirmed') and x.starts_at > now() - interval '2 hours'
    union all select (d::date + k.starts) at time zone 'America/New_York', (d::date + k.ends) at time zone 'America/New_York' from me, private.doug_calendar_blocks k, generate_series(current_date, current_date + 9, interval '1 day') d
      where me.kind = 'doug' and k.active and k.weekday = extract(dow from d) and d::date >= k.from_date and (k.to_date is null or d::date <= k.to_date) and (k.rule = 'weekly' or (k.rule = 'last_weekday_of_month' and d::date + 7 > (date_trunc('month', d) + interval '1 month')::date)))
  select coalesce(jsonb_agg(jsonb_build_array(extract(epoch from s) * 1000, extract(epoch from e) * 1000)), '[]') from b $$;

-- A showing here blocks the same hour on the realtor's RealtorLeve calendar, tells PrepHub, and moves the referring realtor's client along.
-- The calendar copy carries no client id, so it never triggers RealtorLeve's own texts or cancels their other bookings.
create function private.ft_showing_wire() returns trigger language plpgsql security definer set search_path = '' as $$
declare c record; a record; r record; h record; k text := to_char(new.slot at time zone 'America/New_York', 'Dy Mon FMDD, FMHH12:MI AM') || ' ET';
begin
  select * into c from public.ft_clients where id = new.client_id; if c.sample then return null; end if;
  if tg_op = 'UPDATE' and (old.agent_id <> new.agent_id or (old.status in ('pending','accepted','confirmed') and new.status not in ('pending','accepted','confirmed'))) then
    delete from private.doug_calendar_holds x using public.ft_agents f, public.ws_realtors t where f.id = old.agent_id and t.member_workspace_id = f.source_id and t.kind = 'doug' and x.kind = 'showing' and x.slot = old.slot and x.booked_by = 'First-Time Homebuyers';
    update public.ws_realtor_bookings x set canceled_at = now() from public.ft_agents f, public.ws_realtors t where f.id = old.agent_id and t.member_workspace_id = f.source_id and x.realtor_id = t.id and x.slot = old.slot and x.booked_by = 'First-Time Homebuyers' and x.canceled_at is null;
  end if;
  select * into a from public.ft_agents where id = new.agent_id; select address || ', ' || city as line into h from public.ft_homes where id = new.home_id;
  if new.status in ('pending','accepted','confirmed') and a.source_id is not null then
    select * into r from public.ws_realtors where member_workspace_id = a.source_id and active limit 1;
    if r.kind = 'doug' then
      insert into private.doug_calendar_holds (kind, slot, client_name, phone, booked_by, notified_at, notify_status) values ('showing', new.slot, c.first_name || ', ' || h.line, c.phone, 'First-Time Homebuyers', now(), 'ft') on conflict (kind, slot) do nothing;
    elsif r.id is not null then
      insert into public.ws_realtor_bookings (realtor_id, workspace_id, slot, client_name, client_phone, booked_by, status, responded_at) values (r.id, a.source_id, new.slot, c.first_name || ', ' || h.line, c.phone, 'First-Time Homebuyers', case new.status when 'pending' then 'waiting' else 'accepted' end, case when new.status <> 'pending' then now() end)
        on conflict (realtor_id, slot) where canceled_at is null do update set status = excluded.status, responded_at = excluded.responded_at where ws_realtor_bookings.booked_by = 'First-Time Homebuyers';
    end if;
  end if;
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status <> 'confirmed') then
    perform private.ft_log(c.lead_id, 'showing:' || new.id, 'Showing confirmed with ' || a.first_name || ' ' || a.last_name || ' · ' || h.line || ' · ' || k);
    update public.bdm_clients set showing_at = coalesce(showing_at, now()) where lead_id = c.lead_id;
  end if;
  return null;
end $$;
create trigger ft_showing_wire after insert or update of status, agent_id on ft_showings for each row execute function private.ft_showing_wire();

create function private.ft_client_wire() returns trigger language plpgsql security definer set search_path = '' as $$
declare s record; nm text;
begin
  if new.sample or new.lead_id is null then return null; end if;
  if new.agent_id is not null and (tg_op = 'INSERT' or old.agent_id is distinct from new.agent_id) then
    select first_name || ' ' || last_name into nm from public.ft_agents where id = new.agent_id; perform private.ft_log(new.lead_id, 'realtor:' || new.id || ':' || new.agent_id, 'Realtor: ' || nm); end if;
  if new.signed_at is not null and (tg_op = 'INSERT' or old.signed_at is null) then perform private.ft_log(new.lead_id, 'signed:' || new.id, 'Signed the buyer agreement'); end if;
  if tg_op = 'UPDATE' and old.steps is distinct from new.steps then
    for s in select k, v from (values ('contract','Under contract'),('deposit','Escrow deposit sent'),('inspection','Home inspection done'),('insurance','Home insurance set'),('loan','Loan finished'),('walk','Final walk-through done'),('keys','Closed. They have the keys.')) x(k, v) loop
      if new.steps->s.k->>'done' is not null and old.steps->s.k->>'done' is null then perform private.ft_log(new.lead_id, 'step:' || new.id || ':' || s.k, s.v); end if;
    end loop;
    update public.bdm_clients set contract_at = (new.steps->'contract'->>'done')::timestamptz, closed_at = (new.steps->'keys'->>'done')::timestamptz where lead_id = new.lead_id
      and ((new.steps->'contract'->>'done') is distinct from (old.steps->'contract'->>'done') or (new.steps->'keys'->>'done') is distinct from (old.steps->'keys'->>'done'));
  end if;
  return null;
end $$;
create trigger ft_client_wire after insert or update of agent_id, signed_at, steps on ft_clients for each row execute function private.ft_client_wire();

-- The only change to MortgageLeve's list: finished taxes count the same way finished credit already does.
create or replace function private.ml_people() returns table(id uuid, bucket text, score integer, app text) language sql stable security definer set search_path to 'public' as $function$
  with b as (
    select l.id, l.assessment a, coalesce(l.current_readiness_score, 0)::int r,
      coalesce(l.credit_score, (l.assessment->>'credit_score')::numeric, 0)::int cs,
      (select max(d.score) from ws_dpa_ready d where d.dpa_lead_ref = l.id::text and d.retracted_at is null) fixed,
      exists (select 1 from ft_fixes f where f.lead_id = l.id and f.kind = 'tax' and f.undone_at is null) taxed,
      (select case when bool_or(p.submitted_at is not null) then 'Submitted' when count(*) > 0 then 'Started' else 'Not started' end from prephub_applications p where p.lead_id = l.id) app
    from prephub_leads l
    where not ws_is_test_lead(l.lead_id, l.email, l.assessment)
      and not exists (select 1 from lead_operations o where o.lead_id = l.id and o.deleted_at is not null)
  ), e0 as (
    select b.*, lower(coalesce(a->>'tax_returns_2yrs', '')) in ('no','false') tax_was,
      lower(coalesce(a->>'income_70k_plus', '')) in ('no','false') or lower(coalesce(a->>'job_history_2yrs', '')) in ('no','false') inc_no from b
  ), e as (
    select e0.*, greatest(cs, coalesce(fixed, 0)) c2, tax_was and not taxed tax_no,
      least(greatest(r, 100), r + case when fixed >= 640 and cs < 640 then 25 else 0 end + case when tax_was and taxed then 25 else 0 end) eff from e0
  )
  select id, case when eff >= 100 then 'd' when tax_no then 't' else 'i' end, c2, app from e
  where eff >= 100 or (eff = 75 and c2 >= 640 and (tax_no or inc_no)) $function$;

-- Taxes finished: PrepHub gets the note, and the buyer moves to the loan side if that was what held them back.
create function private.ft_tax(p_lead uuid, p_by text, p_done boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_lead is null then return; end if;
  if p_done then
    insert into public.ft_fixes (lead_id, kind, by_name) values (p_lead, 'tax', p_by) on conflict (lead_id, kind) do update set by_name = excluded.by_name, at = now(), undone_at = null where ft_fixes.undone_at is not null;
    perform private.ft_log(p_lead, 'tax:' || p_lead, 'Tax returns finished by ' || coalesce(p_by, 'their tax professional') || '. Ready for the loan side to review.'); perform private.ml_sync(false);
  else update public.ft_fixes set undone_at = now() where lead_id = p_lead and kind = 'tax' and undone_at is null; end if;
end $$;
create function private.ft_team_wire() returns trigger language plpgsql security definer set search_path = '' as $$
declare c record; p record; w uuid; nl uuid;
begin
  select * into c from public.ft_clients where id = new.client_id; if c.sample or c.lead_id is null then return null; end if; select * into p from public.ft_agents where id = new.pro_id;
  if tg_op = 'INSERT' or old.pro_id <> new.pro_id then
    perform private.ft_log(c.lead_id, 'team:' || c.id || ':' || new.role || ':' || new.pro_id, 'Picked ' || coalesce(p.company, p.first_name || ' ' || p.last_name) || ' for ' || case new.role when 'insurance' then 'home insurance' when 'title' then 'title' when 'inspector' then 'the home inspection' when 'tax' then 'tax help' else 'credit help' end);
    -- A TaxLeve member gets the buyer in their own TaxLeve list too, so finishing the work in either place counts.
    if new.role = 'tax' and p.source = 'taxleve' and not exists (select 1 from public.ws_hub_pool h where h.source_ref = c.lead_id::text and h.industry = 'tax' and h.assigned_workspace = p.source_id) then
      insert into public.ws_leads (workspace_id, first_name, last_name, phone, email, state, city, section, sms_consent, call_consent) select p.source_id, l.first_name, l.last_name, l.phone, l.email, coalesce(l.assessment->>'state', 'FL'), l.city, 'new', coalesce((l.assessment->'sms_consent'->>'opted_in')::boolean, false), false from public.prephub_leads l where l.id = c.lead_id returning id into nl;
      insert into public.ws_hub_pool (industry, first_name, last_name, phone, email, state, city, source_ref, assigned_workspace, assigned_lead, assigned_at) select 'tax', first_name, last_name, phone, email, state, city, c.lead_id::text, p.source_id, nl, now() from public.ws_leads where id = nl;
    end if;
  end if;
  if new.role = 'tax' and (new.status = 'done') <> (tg_op = 'UPDATE' and old.status = 'done' and old.pro_id = new.pro_id) then perform private.ft_tax(c.lead_id, coalesce(p.company, p.first_name || ' ' || p.last_name), new.status = 'done'); end if;
  return null;
end $$;
create trigger ft_team_wire after insert or update of pro_id, status on ft_team for each row execute function private.ft_team_wire();
create function private.ft_taxleve_wire() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.industry = 'tax' and new.source_ref ~ '^[0-9a-f-]{36}$' then
    perform private.ft_tax(new.source_ref::uuid, (select coalesce(company, owner_name) from public.ws_workspaces where id = new.workspace_id), true);
    update public.ft_team t set status = 'done' from public.ft_clients c where c.id = t.client_id and c.lead_id = new.source_ref::uuid and t.role = 'tax' and t.status <> 'done';
  end if; return null;
exception when others then raise warning 'ft_taxleve_wire: %', sqlerrm; return null; end $$;
create trigger ft_taxleve_wire after insert on ws_lead_completions for each row execute function private.ft_taxleve_wire();

-- Round robin, now with two rules in front: the realtor who referred the buyer keeps them, and the owner takes turns only if they choose to.
create or replace function ft_assign(p_client uuid, p_switch boolean default false) returns uuid language plpgsql security definer set search_path = public as $$
declare c ft_clients; a uuid;
begin
  perform pg_advisory_xact_lock(hashtext('ft_assign'));
  select * into c from ft_clients where id = p_client for update;
  if c.id is null then return null; end if;
  if c.agent_id is not null and not p_switch then return c.agent_id; end if;
  if not p_switch and c.lead_id is not null then
    select f.id into a from bdm_clients b join ft_agents f on f.source_id in (b.agent_id, b.picked_id) where b.lead_id = c.lead_id and f.active and not f.sample and (f.role = 'agent' or f.shows) order by f.source_id = b.agent_id desc limit 1; end if;
  if a is null then select id into a from ft_agents where active and (role = 'agent' or (role = 'owner' and shows)) and sample = c.sample and id is distinct from c.agent_id and not (id = any(c.past_agents))
    and (c.city is null or cardinality(cities) = 0 or exists (select 1 from unnest(cities) x where lower(x) = lower(c.city)))
    order by assigned_at nulls first, id limit 1; end if;
  if a is null then return c.agent_id; end if;
  update ft_agents set assigned_at = clock_timestamp() where id = a;
  update ft_clients set agent_id = a, past_agents = case when c.agent_id is null then past_agents else past_agents || c.agent_id end where id = c.id;
  return a;
end $$;

-- Pre-approved counts from either place the loan side marks it: MortgageLeve or the DPA Manager.
create function private.ft_is_approved(p_lead uuid) returns timestamptz language sql stable security definer set search_path = '' as $$
  select coalesce((select approved_at from private.ml_clients where lead_id = p_lead), (select max(created_at) from public.prephub_workflow_events where event_key = 'manager-agent-contact:' || p_lead || ':19'), (select updated_at from public.lead_operations where lead_id = p_lead and preapproval_received)) $$;
create or replace function ft_approved() returns setof uuid language sql stable security definer set search_path = '' as $$
  select l.id from public.prephub_leads l where l.assessment->>'site' ilike '%homebuyers%' and l.created_at > now() - interval '1 year' and private.ft_is_approved(l.id) > now() - interval '30 days'
    and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not exists (select 1 from public.ft_clients c where c.lead_id = l.id) limit 10 $$;
create or replace function ft_engines(p_lead uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('approved', private.ft_is_approved(l.id) is not null, 'loan', m.lead_id is not null, 'loan_working', m.talked_at is not null or m.docs_at is not null,
    'credit_fix', coalesce(l.credit_score, (l.assessment->>'credit_score')::numeric, 640) < 640 and not exists (select 1 from public.ws_dpa_ready d where d.dpa_lead_ref = l.id::text and d.retracted_at is null),
    'credit_team', exists (select 1 from public.ws_hub_pool p where p.source_ref = l.id::text and p.industry = 'credit repair' and p.assigned_workspace is not null),
    'tax_fix', lower(coalesce(l.assessment->>'tax_returns_2yrs','yes')) in ('no','false') and not exists (select 1 from public.ft_fixes f where f.lead_id = l.id and f.kind = 'tax' and f.undone_at is null), 'ready', coalesce(l.current_readiness_score, l.initial_readiness_score))
  from public.prephub_leads l left join private.ml_clients m on m.lead_id = l.id where l.id = p_lead $$;

-- What each connection is doing, for the owner's page.
create function ft_wires() returns jsonb language sql stable security definer set search_path = '' as $$
  with l as (select id from public.prephub_leads where assessment->>'site' ilike '%homebuyers%' and not public.ws_is_test_lead(lead_id, email, assessment))
  select jsonb_build_object('buyers', (select count(*) from l), 'loan', (select count(*) from private.ml_clients m join l on l.id = m.lead_id), 'approved', (select count(*) from l where private.ft_is_approved(l.id) is not null),
    'credit', (select count(distinct p.source_ref) from public.ws_hub_pool p join l on l.id::text = p.source_ref where p.industry = 'credit repair'), 'tax', (select count(*) from public.ft_fixes where undone_at is null),
    'realtors', (select count(*) from public.ft_agents where source = 'realtorleve'), 'taxpros', (select count(*) from public.ft_agents where source = 'taxleve'),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('line', e.data->>'line', 'who', p.first_name, 'at', e.created_at) order by e.created_at desc) from (select * from public.prephub_workflow_events where event_type = 'ft_homebuyers' order by created_at desc limit 12) e join public.prephub_leads p on p.id = e.lead_id), '[]')) $$;
revoke all on function ft_busy(uuid), ft_wires() from public, anon, authenticated; grant execute on function ft_busy(uuid), ft_wires() to service_role;
revoke all on function private.ft_log(uuid,text,text), private.ft_sync_people(), private.ft_tax(uuid,text,boolean), private.ft_is_approved(uuid) from public;
select cron.schedule('ft-people-sync', '*/5 * * * *', 'select private.ft_sync_people()');

-- Favorite homes follow the buyer, newest first, and their realtor sees them.
alter table ft_clients add saved text[] not null default '{}';
