-- Everything a buyer expects on a home page, plus sorting, monthly payments, alerts and shopping together.
alter table ft_homes add column if not exists taxes int, add column if not exists tax_year smallint, add column if not exists hoa int, add column if not exists year_built smallint, add column if not exists lot int,
  add column if not exists garage smallint, add column if not exists pool boolean, add column if not exists listed_on date, add column if not exists tour_url text, add column if not exists plans jsonb not null default '[]',
  add column if not exists schools jsonb, add column if not exists opens jsonb not null default '[]', add column if not exists opens_until timestamptz, add column if not exists details jsonb not null default '[]',
  add column if not exists first_price int, add column if not exists cut int, add column if not exists cut_at timestamptz, add column if not exists flood text, add column if not exists flood_at timestamptz;
alter table ft_settings add column if not exists rate numeric not null default 7.21, add column if not exists rate_on date default '2026-12-24', add column if not exists rate_tried timestamptz;

create table if not exists ft_home_history (id bigint generated always as identity primary key, home_id text not null, day date not null default current_date, what text not null, price int not null);
create index if not exists ft_home_history_home on ft_home_history (home_id, day desc);
create table if not exists ft_groups (id uuid primary key default gen_random_uuid(), code text not null unique, sample boolean not null default false, made_at timestamptz not null default now());
create table if not exists ft_devices (id text primary key, sample boolean not null default false, name text, push text, searches jsonb not null default '[]', saved text[] not null default '{}', group_id uuid references ft_groups(id) on delete set null, looked_at timestamptz not null default now(), told_at timestamptz not null default now(), made_at timestamptz not null default now(), seen_at timestamptz not null default now());
create index if not exists ft_devices_group on ft_devices (group_id); create index if not exists ft_devices_told on ft_devices (told_at) where push is not null;
create table if not exists ft_group_notes (id bigint generated always as identity primary key, group_id uuid not null references ft_groups(id) on delete cascade, device_id text not null, name text not null, body text not null, home_id text, at timestamptz not null default now());
create index if not exists ft_group_notes_group on ft_group_notes (group_id, id desc);
alter table ft_home_history enable row level security; alter table ft_groups enable row level security; alter table ft_devices enable row level security; alter table ft_group_notes enable row level security;
revoke all on ft_home_history, ft_groups, ft_devices, ft_group_notes from anon, authenticated; grant all on ft_home_history, ft_groups, ft_devices, ft_group_notes to service_role;

-- The full monthly cost, by the same rules as pay.ts: 3.5% down, 30 years, this week's average rate, taxes, insurance, mortgage insurance and the HOA fee.
create or replace function monthly(h ft_homes) returns int language sql stable set search_path = '' as $$
  select round(h.price * 0.965 * (s.rate / 1200) / (1 - power(1 + s.rate / 1200, -360)) + h.price * (case when h.state = 'FL' then 0.018 else 0.012 end) / 12
    + h.price * (case when h.kind = 'Townhome' then 0.006 when h.state = 'FL' then 0.012 else 0.006 end) / 12 + h.price * 0.965 * 0.0075 / 12 + coalesce(h.hoa, 0))::int from public.ft_settings s limit 1 $$;
revoke all on function monthly(ft_homes) from public, anon, authenticated; grant execute on function monthly(ft_homes) to service_role;
-- Homes inside a shape someone drew on the map.
create or replace function ft_inside(p text) returns setof ft_homes language sql stable set search_path = '' as $$ select h.* from public.ft_homes h where p::polygon @> point(h.lng, h.lat) $$;
revoke all on function ft_inside(text) from public, anon, authenticated; grant execute on function ft_inside(text) to service_role;

create or replace function private.ft_home_was() returns trigger language plpgsql security definer set search_path = '' as $$ begin
  if tg_op = 'INSERT' then if new.first_price > new.price and new.cut is null then new.cut := new.first_price - new.price; new.cut_at := new.modified_at; end if; return new; end if;
  if new.price < old.price then new.cut := old.price - new.price; new.cut_at := now(); elsif new.price > old.price then new.cut := null; new.cut_at := null; end if; return new; end $$;
create or replace function private.ft_home_log() returns trigger language plpgsql security definer set search_path = '' as $$ begin
  if tg_op = 'INSERT' then
    insert into public.ft_home_history (home_id, day, what, price) values (new.id, coalesce(new.listed_on, new.added_at::date, current_date), 'Listed for sale', coalesce(new.first_price, new.price));
    if new.first_price <> new.price then insert into public.ft_home_history (home_id, day, what, price) values (new.id, coalesce(new.modified_at::date, current_date), 'Price change', new.price); end if;
  else
    if new.price <> old.price then insert into public.ft_home_history (home_id, what, price) values (new.id, 'Price change', new.price); end if;
    if new.status <> old.status then insert into public.ft_home_history (home_id, what, price) values (new.id, case when new.status = 'Active' then 'Back on the market' else 'Off the market' end, new.price); end if;
  end if; return null; end $$;
drop trigger if exists ft_home_was on ft_homes; create trigger ft_home_was before insert or update of price on ft_homes for each row when (not new.sample) execute function private.ft_home_was();
drop trigger if exists ft_home_log on ft_homes; create trigger ft_home_log after insert or update of price, status on ft_homes for each row when (not new.sample) execute function private.ft_home_log();

-- Made-up homes get made-up details, moved forward every day so open houses and "days listed" stay true to life.
create or replace function private.ft_samples() returns void language sql security definer set search_path = '' as $$
  with n as (select id, substr(id, 2)::int i, price p, sqft q, beds b, kind = 'Townhome' t, (current_date + ((6 - extract(dow from current_date)::int + 7) % 7) + case when extract(dow from current_date) = 6 then 7 else 0 end) sat from public.ft_homes where sample and id ~ '^S\d+$')
  update public.ft_homes h set taxes = round(n.p * 0.0125 / 10) * 10, tax_year = extract(year from current_date)::int - 1, hoa = case when n.t then 180 + (n.i * 37) % 9 * 25 when n.i % 5 = 0 then 45 + n.i % 4 * 20 else 0 end,
    year_built = 1958 + (n.i * 29) % 66, lot = case when n.t then 1400 + (n.i * 13) % 9 * 110 else 5200 + (n.i * 41) % 17 * 260 end, garage = case when h.about ~* 'two-car' then 2 when h.about ~* 'one-car' then 1 when h.about ~* 'garage' then 1 else (n.i * 7) % 3 end, pool = h.about ~* 'pool' or n.i % 6 = 1,
    listed_on = current_date - ((n.i * 11) % 58), added_at = now() - ((n.i * 11) % 58) * interval '1 day', first_price = case when n.i % 6 = 2 then n.p + 10000 + n.i % 4 * 5000 else n.p end, cut = case when n.i % 6 = 2 then 10000 + n.i % 4 * 5000 end, cut_at = case when n.i % 6 = 2 then now() - (n.i % 9) * interval '1 day' end,
    schools = '{"elementary":"Sample Elementary","middle":"Sample Middle","high":"Sample High","district":"Broward"}', flood = (array['X','X','AE','AH'])[1 + n.i % 4], flood_at = now(),
    opens = case when n.i % 7 = 1 then jsonb_build_array(jsonb_build_object('from', (n.sat + time '13:00') at time zone 'America/New_York', 'to', (n.sat + time '15:00') at time zone 'America/New_York')) else '[]' end, opens_until = case when n.i % 7 = 1 then (n.sat + time '15:00') at time zone 'America/New_York' end,
    details = jsonb_build_array(jsonb_build_array('Cooling', 'Central air'), jsonb_build_array('Heating', 'Electric'), jsonb_build_array('Roof', (array['Shingle','Tile','Metal'])[1 + n.i % 3]), jsonb_build_array('Stories', case when n.t then '2' else '1' end), jsonb_build_array('Laundry', 'In the home'), jsonb_build_array('Appliances', 'Refrigerator, range, dishwasher'))
  from n where h.id = n.id;
  delete from public.ft_home_history where home_id ~ '^S\d+$';
  insert into public.ft_home_history (home_id, day, what, price) select id, listed_on, 'Listed for sale', first_price from public.ft_homes where sample and id ~ '^S\d+$' union all select id, greatest(cut_at::date, listed_on), 'Price change', price from public.ft_homes where sample and cut is not null and id ~ '^S\d+$';
$$;
revoke all on function private.ft_samples(), private.ft_home_was(), private.ft_home_log() from public, anon, authenticated;
select private.ft_samples();
notify pgrst, 'reload schema';
do $$ begin if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.schedule('ft-samples', '7 5 * * *', 'select private.ft_samples()'); end if; end $$;
