alter table public.prephub_page_presence add column visitor_id uuid;

-- Bind the public browser identifier only to this signed-in client's own heartbeat.
create function public.link_prephub_presence_browser(p_session uuid,p_visitor uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or p_visitor is null then return false; end if;
  update public.prephub_page_presence p set visitor_id=p_visitor
  from public.prephub_leads l
  where p.session_id=p_session and p.user_id=auth.uid()
    and l.id=p.lead_id and l.user_id=p.user_id
    and p.seen_at>=now()-interval '45 seconds';
  return found;
end;
$$;
revoke all on function public.link_prephub_presence_browser(uuid,uuid) from public,anon;
grant execute on function public.link_prephub_presence_browser(uuid,uuid) to authenticated;

-- The Manager Edge Function independently checks the signed-in owner's role before using this RPC.
create function public.daisy_owner_online_presence()
returns table(website_count bigint,prephub_clients jsonb,as_of timestamptz)
language sql stable set search_path='' as $$
  with signed_in_accounts as (
    select p.lead_id,p.visitor_id,p.tab,p.seen_at,p.session_id,p.visible,
      nullif(btrim(concat_ws(' ',nullif(btrim(l.first_name),''),nullif(btrim(l.last_name),''))),'') as name
    from public.prephub_page_presence p
    join public.prephub_leads l on l.id=p.lead_id and l.user_id=p.user_id
    left join public.lead_operations o on o.lead_id=l.id
    where p.seen_at between now()-interval '45 seconds' and now()
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  ), current_sections as (
    select distinct on (lead_id) name,tab,seen_at
    from signed_in_accounts
    order by lead_id,visible desc,seen_at desc,session_id
  )
  select
    (select count(distinct v.visitor_id) from public.site_daily_visitors v
      where v.scope='website' and v.last_seen_at between now()-interval '45 seconds' and now()
        and not exists(select 1 from signed_in_accounts a where a.visitor_id::text=v.visitor_id::text)),
    coalesce((select jsonb_agg(jsonb_build_object('name',name,'tab',tab) order by seen_at desc,name,tab)
      from current_sections),'[]'::jsonb),
    now();
$$;
revoke all on function public.daisy_owner_online_presence() from public,anon,authenticated;
grant execute on function public.daisy_owner_online_presence() to service_role;
