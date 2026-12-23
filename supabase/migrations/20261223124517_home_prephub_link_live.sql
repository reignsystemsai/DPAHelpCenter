-- Same SQL as 20261223120000_home_prephub_link.sql, which never ran: another release took that number seconds earlier.
-- One-tap PREPHUB link right after an under-100% buyer books their call on the homepage.
-- Same rule as home_application_link: only for a brand new lead whose email has never been used here.
create or replace function public.home_prephub_link(p_lead uuid)
returns uuid language plpgsql security definer set search_path to '' as $$
begin
  if not exists (
    select 1 from public.prephub_leads l
    where l.id = p_lead and l.created_at > now() - interval '1 hour' and l.current_readiness_score < 100 and l.user_id is null
      and not exists (select 1 from public.prephub_leads x where lower(trim(x.email)) = lower(trim(l.email)) and x.id <> l.id)
      and not exists (select 1 from auth.users u where lower(u.email) = lower(trim(l.email)))
  ) then return null; end if;
  return public.prephub_issue_entry_link(p_lead, 'prephub');
end $$;
revoke all on function public.home_prephub_link(uuid) from public, anon, authenticated;
grant execute on function public.home_prephub_link(uuid) to service_role;
