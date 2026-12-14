create or replace function public.manager_online_counts()
returns table (website_count bigint, prephub_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(distinct v.visitor_id)
       from public.site_daily_visitors as v
      where v.scope = 'website'
        and v.last_seen_at >= now() - interval '45 seconds'),
    (select count(distinct p.lead_id)
       from public.prephub_page_presence as p
      where p.seen_at >= now() - interval '45 seconds')
  where private.is_manager();
$$;

revoke all on function public.manager_online_counts() from public, anon;
grant execute on function public.manager_online_counts() to authenticated;
