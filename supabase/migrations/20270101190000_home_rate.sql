-- The 30-year fixed mortgage rate behind every home price estimate: PREPHUB, the website and Program Tracks all read this one.
-- Source: the 30-year fixed FHA index from Optimal Blue, published by the St. Louis Fed (FRED, OBMMIFHA30YF). A new number every business day, one day behind. Checked every hour during the day.
-- It is copyrighted and free to use with the source named, so the page names it.
create table private.home_rate (on_date date primary key, rate numeric(5,3) not null check (rate between 2 and 15), got_at timestamptz not null default now());
create table private.home_rate_fetch (id boolean primary key default true check (id), request_id bigint, asked_at timestamptz);
insert into private.home_rate (on_date, rate) values ('2026-12-29', 7.020);
insert into private.home_rate_fetch (id) values (true);
alter table private.home_rate enable row level security; alter table private.home_rate_fetch enable row level security;
revoke all on private.home_rate, private.home_rate_fetch from public, anon, authenticated;

create function private.home_rate_now() returns numeric language sql stable security definer set search_path to '' as $$ select coalesce((select rate from private.home_rate order by on_date desc limit 1), 7.02) $$;
create function public.home_rate() returns jsonb language sql stable security definer set search_path to '' as $$ select jsonb_build_object('rate', rate, 'on', on_date) from private.home_rate order by on_date desc limit 1 $$;

-- Reads the newest line of the file. A number that isn't a date and a rate, or that jumps more than a point and a half in one go, is left out.
create function private.home_rate_read(p_csv text) returns boolean language plpgsql security definer set search_path to '' as $$
declare m text[]; d date; r numeric;
begin
  select x into m from regexp_matches(coalesce(p_csv, ''), '(?:^|\n)(20\d\d-\d\d-\d\d),(\d{1,2}\.\d{1,3})\s*(?=\n|$)', 'g') with ordinality q(x, n) order by x[1] desc limit 1;
  if m is null then return false; end if;
  d := m[1]::date; r := m[2]::numeric;
  if d > current_date + 1 or r not between 2 and 15 or abs(r - private.home_rate_now()) > 1.5 then return false; end if;
  insert into private.home_rate (on_date, rate) values (d, r) on conflict (on_date) do update set rate = excluded.rate, got_at = now() where private.home_rate.rate <> excluded.rate;
  return true;
end $$;
create function private.home_rate_tick() returns void language plpgsql security definer set search_path to '' as $$
declare f private.home_rate_fetch; c text; last date;
begin
  select * into f from private.home_rate_fetch where id for update;
  if f.request_id is not null then
    select content into c from net._http_response where id = f.request_id and status_code = 200;
    if c is not null then perform private.home_rate_read(c); update private.home_rate_fetch set request_id = null where id; end if;
  end if;
  if f.asked_at is null or f.asked_at < now() - interval '50 minutes' then
    update private.home_rate_fetch set request_id = net.http_get(url := 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=OBMMIFHA30YF&cosd=' || (current_date - 21), headers := '{"User-Agent":"Mozilla/5.0 (compatible; DPAHelpCenter/1.0; +https://www.dpahelpcenter.com)"}', timeout_milliseconds := 30000), asked_at = now() where id;
  end if;
  -- Nothing new for 10 days means the source changed or is down.
  select max(on_date) into last from private.home_rate;
  if last < current_date - 10 then
    insert into public.doug_business_alerts (event_key, kind, source, summary, next_step, sms_status)
    values ('home-rate-old-' || last, 'approval_needed', 'PREPHUB', 'The mortgage rate in PREPHUB has not updated since ' || to_char(last, 'FMMonth FMDD') || '.', 'Ask Claude to check where the FHA rate comes from.', 'logged') on conflict (event_key) do nothing;
  end if;
end $$;
-- Program Tracks uses the same rate the client sees.
create or replace function private.house_ratio(p_price numeric, p_income numeric) returns numeric language sql stable security definer set search_path to '' as $$
 select case when p_income>0 and p_price>0 then round(((p_price*0.965*1.0175)*(r/1200)/(1-power(1+r/1200,-360))+p_price*(0.965*0.0055+0.011+0.015)/12)/(p_income/12)*100) end from (select private.home_rate_now() r) q $$;
revoke all on function private.home_rate_now(), private.home_rate_read(text), private.home_rate_tick(), private.house_ratio(numeric,numeric) from public, anon, authenticated;
revoke all on function public.home_rate() from public; grant execute on function public.home_rate() to anon, authenticated, service_role;
select cron.schedule('home-rate', '23,26 11-23 * * *', 'select private.home_rate_tick()');
