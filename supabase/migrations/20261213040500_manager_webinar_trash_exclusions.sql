CREATE OR REPLACE FUNCTION public.webinar_lead_follow_up(p_webinar uuid DEFAULT NULL::uuid, p_lead uuid DEFAULT NULL::uuid)
 RETURNS TABLE(webinar_id uuid, lead_id uuid, title text, first_name text, watched_percent integer, recorded_buttons text[], live_joins bigint, live_seconds bigint, live_buttons text[], live_clicks bigint, prephub_login_at timestamp with time zone, first_watched_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_webinar is null and p_lead is null then return; end if;
  return query
  with leads as (
    select r.webinar_id,r.lead_id from public.webinar_registrations r
      where r.lead_id is not null and (r.attended_at is not null or r.cta_clicked_at is not null)
      and (p_webinar is null or r.webinar_id=p_webinar) and (p_lead is null or r.lead_id=p_lead)
    union
    select s.webinar_id,s.lead_id from public.webinar_watch_sessions s
      where s.lead_id is not null and (s.kind='live' or s.watched_seconds>0)
      and (p_webinar is null or s.webinar_id=p_webinar) and (p_lead is null or s.lead_id=p_lead)
  )
  select w.id,l.id,w.title,l.first_name,greatest(rec.pct,recording.pct),
    array(select distinct label from unnest(rec.labels || recording.labels) as label),live.joins,live.seconds,lc.labels,lc.clicks,
    case when u.last_sign_in_at>watched.first_at and exists (
      select 1 from public.prephub_page_presence p where p.lead_id=l.id and p.user_id=l.user_id
        and p.seen_at>=u.last_sign_in_at
    ) then u.last_sign_in_at end, watched.first_at
  from leads keys
  join public.webinars w on w.id=keys.webinar_id
  join public.prephub_leads l on l.id=keys.lead_id
  left join auth.users u on u.id=l.user_id
  cross join lateral (
    select max(r.watched_percent) filter(where r.attended_at is not null) as pct,min(r.attended_at) as first_at,
      array(select distinct coalesce(e.value->>'label',e.key)
        from public.webinar_registrations t cross join lateral jsonb_each(coalesce(t.tracking->'cta_clicks',
          case when t.cta_clicked_at is not null then jsonb_build_object(w.cta_text,t.cta_clicked_at) end,'{}'::jsonb)) e
        where t.webinar_id=w.id and t.lead_id=l.id) as labels
    from public.webinar_registrations r where r.webinar_id=w.id and r.lead_id=l.id
  ) rec
  cross join lateral (
    select count(*) as joins,coalesce(sum(s.watched_seconds),0) as seconds,min(s.started_at) as first_at
    from public.webinar_watch_sessions s where s.webinar_id=w.id and s.lead_id=l.id and s.kind='live'
  ) live
  cross join lateral (
    select count(*) as clicks,coalesce(array_agg(distinct e.value->>'label'),'{}'::text[]) as labels
    from public.webinar_watch_sessions s cross join lateral jsonb_each(s.live_clicks) e
    where s.webinar_id=w.id and s.lead_id=l.id and s.kind='live'
  ) lc
  cross join lateral (
    select floor(max(s.watched_seconds)*100.0/coalesce(w.duration_seconds,w.duration_minutes*60))::integer as pct,
      min(s.started_at) filter(where s.watched_seconds>0) as first_at,
      array(select distinct e.value->>'label' from public.webinar_watch_sessions t
        cross join lateral jsonb_each(t.recorded_clicks) e
        where t.webinar_id=w.id and t.lead_id=l.id and t.kind='on_demand') as labels
    from public.webinar_watch_sessions s
    where s.webinar_id=w.id and s.lead_id=l.id and s.kind='on_demand' and s.watched_seconds>0
  ) recording
  cross join lateral (select least(rec.first_at,live.first_at,recording.first_at) as first_at) watched
  where not exists (
    select 1 from public.lead_operations o where o.lead_id=l.id and o.deleted_at is not null
  )
  order by watched.first_at desc nulls last limit 500;
end;
$function$;

CREATE OR REPLACE FUNCTION public.webinar_live_offer_total(p_webinar uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select count(*)
  from public.webinar_watch_sessions s cross join lateral jsonb_object_keys(s.live_clicks) k
  where s.webinar_id=p_webinar and s.kind='live'
    and not exists (
    select 1 from public.lead_operations o where o.lead_id=s.lead_id and o.deleted_at is not null
  );
$function$;

CREATE OR REPLACE FUNCTION public.webinar_watch_totals()
 RETURNS TABLE(webinar_id uuid, on_demand bigint, live bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select s.webinar_id,count(*) filter(where s.kind='on_demand'),count(*) filter(where s.kind='live')
  from public.webinar_watch_sessions s
  where not exists (
    select 1 from public.lead_operations o where o.lead_id=s.lead_id and o.deleted_at is not null
  )
  group by s.webinar_id;
$function$;
