-- True only for a lead saved in the last hour whose email has never been used here.
create or replace function public.home_new_lead(p_lead uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.prephub_leads l
    where l.id = p_lead and l.created_at > now() - interval '1 hour' and l.user_id is null
      and not exists (select 1 from public.prephub_leads x where lower(trim(x.email)) = lower(trim(l.email)) and x.id <> l.id)
      and not exists (select 1 from auth.users u where lower(u.email) = lower(trim(l.email))))
$$;
revoke all on function public.home_new_lead(uuid) from public, anon, authenticated;
grant execute on function public.home_new_lead(uuid) to service_role;
