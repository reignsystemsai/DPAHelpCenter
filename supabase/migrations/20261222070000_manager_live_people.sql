-- Manager: who is on right now. Read-only, active managers only.
-- People signed in to PREPHUB with the page showing, plus website visitors whose browser has signed in to PREPHUB before.
-- Everyone else on the website is only counted (guests), never named.
create or replace function public.manager_live_people()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return (
    with inside as (
      select distinct on (p.lead_id) p.lead_id, 'In PREPHUB · ' || case p.tab when 'overview' then 'Home' when 'income' then 'Income & debts'
        when 'employment' then 'Work history' else initcap(p.tab) end as at
      from public.prephub_page_presence p
      where p.visible and p.seen_at >= now() - interval '45 seconds' order by p.lead_id, p.seen_at desc
    ), web as (
      select distinct v.visitor_id::text as vid from public.site_daily_visitors v
      where v.scope = 'website' and v.last_seen_at >= now() - interval '45 seconds'
    ), known as (
      select distinct on (w.vid) w.vid, p.lead_id from web w
      join public.prephub_page_presence p on p.visitor_id::text = w.vid order by w.vid, p.seen_at desc
    ), people as (
      select lead_id, at from inside
      union all
      select distinct k.lead_id, 'On the website' from known k where not exists (select 1 from inside i where i.lead_id = k.lead_id)
    )
    select jsonb_build_object('people', coalesce((select jsonb_agg(jsonb_build_object('id', lead_id, 'at', at)) from people), '[]'::jsonb),
      'guests', (select count(*) from web w where not exists (select 1 from known k where k.vid = w.vid)))
  );
end $$;
revoke all on function public.manager_live_people() from public, anon;
grant execute on function public.manager_live_people() to authenticated;
