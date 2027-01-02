-- The tank, month by month. One line per person per month they left ('go') or were brought back to ('stay'), with how far they were.
create table public.lead_month_marks (
  lead_id uuid not null references public.prephub_leads(id) on delete cascade, month text not null check (month ~ '^20\d\d-(0[1-9]|1[0-2])$'),
  act text not null check (act in ('go', 'stay')), step smallint not null check (step between 0 and 4), auto boolean not null default false,
  moved_by uuid, moved_at timestamptz not null default now(), primary key (lead_id, month));
alter table public.lead_month_marks enable row level security;
revoke all on public.lead_month_marks from public, anon, authenticated;
-- The last time each month's automatic moves were kept, and who an archive rule is waiting on until their month ends.
create table private.month_runs (month text primary key, at timestamptz not null default now());
create table private.month_archive_holds (lead_id uuid primary key references public.prephub_leads(id) on delete cascade, ws_lead uuid not null, at timestamptz not null default now());

create function private.month_now() returns text language sql stable set search_path to '' as $$ select to_char(now() at time zone 'America/New_York', 'YYYY-MM') $$;
-- The month someone is in: the month after their last 'go', the month of their last 'stay', or the month they came in.
create function private.tank_month(p_lead uuid) returns text language sql stable security definer set search_path to '' as $$
  select coalesce((select case when m.act = 'go' then to_char((m.month || '-01')::date + interval '1 month', 'YYYY-MM') else m.month end from public.lead_month_marks m where m.lead_id = p_lead order by m.month desc limit 1),
    (select to_char(l.created_at at time zone 'America/New_York', 'YYYY-MM') from public.prephub_leads l where l.id = p_lead)) $$;

create function public.manager_months() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_object_agg(q.lead_id, q.m) from (select lead_id, jsonb_object_agg(month, jsonb_build_object('act', act, 'row', step)) m from public.lead_month_marks group by lead_id) q), '{}');
end $$;
-- One move by hand. Anything after that month is undone, because they were never there.
create function public.manager_month_move(p_lead uuid, p_month text, p_act text, p_step int) returns void language plpgsql security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  delete from public.lead_month_marks where lead_id = p_lead and month > p_month;
  insert into public.lead_month_marks (lead_id, month, act, step, moved_by) values (p_lead, p_month, p_act, p_step, auth.uid())
    on conflict (lead_id, month) do update set act = excluded.act, step = excluded.step, auto = false, moved_by = excluded.moved_by, moved_at = now();
end $$;
-- Undo: put one person's moves back to what they were.
create function public.manager_month_undo(p_lead uuid, p_marks jsonb) returns void language plpgsql security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  delete from public.lead_month_marks where lead_id = p_lead;
  insert into public.lead_month_marks (lead_id, month, act, step, moved_by) select p_lead, e.key, e.value->>'act', (e.value->>'row')::smallint, auth.uid() from jsonb_each(coalesce(p_marks, '{}')) e;
end $$;
-- The month-end moves that happened by themselves. A move by hand is never written over.
create function public.manager_month_keep(p_rows jsonb) returns int language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  insert into public.lead_month_marks (lead_id, month, act, step, auto, moved_by)
    select (r->>'id')::uuid, r->>'month', 'go', (r->>'row')::smallint, true, auth.uid() from jsonb_array_elements(coalesce(p_rows, '[]')) r
    where r->>'month' < private.month_now() and exists (select 1 from public.prephub_leads l where l.id = (r->>'id')::uuid)
    on conflict (lead_id, month) do nothing;
  get diagnostics n = row_count;
  insert into private.month_runs (month) values (private.month_now()) on conflict (month) do update set at = now();
  return n;
end $$;

-- LeadLeve's archive rules used to pause PREPHUB the same day. Now nobody leaves the tank before their month ends. CreditLeve itself still archives them as before.
create or replace function public.ws_prephub_pause() returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare src text; stamp timestamptz := now(); who uuid;
begin
  if new.section is not distinct from old.section then return new; end if;
  select source_ref into src from ws_hub_pool where assigned_lead = new.id order by assigned_at desc nulls last limit 1;
  if src is null then return new; end if;
  if new.section in ('archive', 'dpa_archive') then
    select lead_id into who from lead_operations where lead_id::text = src and archived_at is null and deleted_at is null;
    if who is not null and private.tank_month(who) >= private.month_now() then
      insert into private.month_archive_holds (lead_id, ws_lead) values (who, new.id) on conflict (lead_id) do update set ws_lead = excluded.ws_lead;
      return new;
    end if;
    update lead_operations set archived_at = stamp where lead_id = who;
    if found then new.prephub_paused_at := stamp; end if;
  elsif old.section in ('archive', 'dpa_archive') then
    delete from private.month_archive_holds h where h.ws_lead = new.id;
    if old.prephub_paused_at is not null then
      update lead_operations set archived_at = null where lead_id::text = src and archived_at = old.prephub_paused_at;
      new.prephub_paused_at := null;
    end if;
  end if;
  return new;
end $function$;
-- After a month ends and its moves are kept, the people who stayed behind are archived with their month.
create function private.month_end_archive() returns int language plpgsql security definer set search_path to '' as $$
declare h record; stamp timestamptz := now(); n int := 0;
begin
  if not exists (select 1 from private.month_runs where month = private.month_now()) then return 0; end if;
  for h in select q.* from private.month_archive_holds q where private.tank_month(q.lead_id) < private.month_now() loop
    update public.ws_leads w set prephub_paused_at = stamp where w.id = h.ws_lead and w.section in ('archive', 'dpa_archive')
      and exists (select 1 from public.lead_operations o where o.lead_id = h.lead_id and o.archived_at is null and o.deleted_at is null and coalesce(o.pipeline_stage, 'New Leads') not in ('Under Contract', 'Clear to Close', 'Closed Date'));
    if found then update public.lead_operations set archived_at = stamp where lead_id = h.lead_id; n := n + 1; end if;
    delete from private.month_archive_holds where lead_id = h.lead_id;
  end loop;
  return n;
end $$;
revoke all on function public.manager_months(), public.manager_month_move(uuid, text, text, int), public.manager_month_undo(uuid, jsonb), public.manager_month_keep(jsonb), private.month_now(), private.tank_month(uuid), private.month_end_archive() from public, anon, authenticated;
grant execute on function public.manager_months(), public.manager_month_move(uuid, text, text, int), public.manager_month_undo(uuid, jsonb), public.manager_month_keep(jsonb) to authenticated;
select cron.schedule('month-end-archive', '25 * * * *', 'select private.month_end_archive()');
