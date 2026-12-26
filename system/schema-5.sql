-- Daisy: when we first saw each home, so she can say what's new, and a light count of requests so nobody can run up the bill.
alter table ft_homes add added_at timestamptz not null default now();
create index ft_homes_added on ft_homes (added_at) where status = 'Active';
create table ft_daisy_uses (id bigint generated always as identity primary key, who text not null, at timestamptz not null default now());
create index ft_daisy_uses_at on ft_daisy_uses (at, who);
alter table ft_daisy_uses enable row level security; revoke all on ft_daisy_uses from anon, authenticated;
create function ft_daisy_ok(p_who text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.ft_daisy_uses where at < now() - interval '1 day';
  if (select count(*) from public.ft_daisy_uses where who = p_who and at > now() - interval '1 hour') >= 80 or (select count(*) from public.ft_daisy_uses) >= 3000 then return false; end if;
  insert into public.ft_daisy_uses(who) values (p_who); return true;
end $$;
revoke all on function ft_daisy_ok(text) from public, anon, authenticated; grant execute on function ft_daisy_ok(text) to service_role;
