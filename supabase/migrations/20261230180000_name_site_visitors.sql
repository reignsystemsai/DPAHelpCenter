-- "Active now" shows real people. A browser gets a name once that person fills in the form or opens their own link.
create table private.site_visitor_people(visitor_id uuid primary key, form_key text not null, seen_at timestamptz not null default now());
revoke all on private.site_visitor_people from public, anon, authenticated;

-- Called only by the visit counter. A form key we don't know is ignored.
create function public.site_visitor_person(p_visitor uuid, p_form text) returns void language sql security definer set search_path to '' as $$
  insert into private.site_visitor_people(visitor_id, form_key)
  select p_visitor, p_form where p_visitor is not null and length(p_form) <= 80
    and (exists (select 1 from public.prephub_leads where lead_id = p_form) or exists (select 1 from public.form_started where form_key = p_form))
  on conflict (visitor_id) do update set form_key = excluded.form_key, seen_at = now();
$$;
revoke all on function public.site_visitor_person(uuid, text) from public, anon, authenticated;
grant execute on function public.site_visitor_person(uuid, text) to service_role;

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
      select distinct on (v.visitor_id) v.visitor_id::text as vid, v.path, v.last_seen_at as seen from public.site_daily_visitors v
      where v.scope = 'website' and v.last_seen_at >= now() - interval '1 hour' order by v.visitor_id, v.last_seen_at desc
    ), known as (
      select w.vid, w.path, w.seen, coalesce(a.id, b.lead_id) as lead_id,
        coalesce(nullif(btrim(concat_ws(' ', a.first_name, a.last_name)), ''), nullif(btrim(concat_ws(' ', f.first_name, f.last_name)), ''), nullif(btrim(concat_ws(' ', c.first_name, c.last_name)), '')) as name
      from web w
      left join private.site_visitor_people s on s.visitor_id::text = w.vid
      left join public.prephub_leads a on a.lead_id = s.form_key
      left join public.form_started f on f.form_key = s.form_key
      left join lateral (select p.lead_id from public.prephub_page_presence p where p.visitor_id::text = w.vid order by p.seen_at desc limit 1) b on true
      left join public.prephub_leads c on c.id = b.lead_id
    ), named as (
      select distinct on (coalesce(lead_id::text, name)) lead_id as id, name, path, seen from known where name is not null order by coalesce(lead_id::text, name), seen desc
    ), people as (
      select i.lead_id as id, i.at, null::text as path, nullif(btrim(concat_ws(' ', l.first_name, l.last_name)), '') as name from inside i left join public.prephub_leads l on l.id = i.lead_id
      union all
      select n.id, 'On the website', n.path, n.name from named n where n.seen >= now() - interval '45 seconds' and not exists (select 1 from inside i where i.lead_id = n.id)
    )
    select jsonb_build_object('people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'at', at, 'path', path, 'name', name)) from people), '[]'::jsonb),
      'guests', (select count(*) from known where name is null and seen >= now() - interval '45 seconds'),
      'recent', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'path', path, 'seen', seen) order by seen desc) from named), '[]'::jsonb),
      'unnamed', (select count(*) from known where name is null))
  );
end $$;
