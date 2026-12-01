alter table public.webinar_watch_sessions
  add column if not exists recorded_clicks jsonb not null default '{}'::jsonb;

create or replace function public.record_webinar_recording_progress(
  p_webinar uuid, p_watch uuid, p_seconds integer, p_user uuid, p_cta text, p_position integer, p_token uuid
) returns boolean language plpgsql set search_path='' as $$
declare
  webinar public.webinars%rowtype;
  viewer uuid;
  duration integer;
  seconds integer;
  buttons jsonb := '{}'::jsonb;
  item jsonb;
begin
  select * into webinar from public.webinars
  where id=p_webinar and status='active' and settings->>'playback'='instant'
    and (video_path is not null or video_url is not null);
  if not found then return false; end if;

  if p_token is not null then
    select registration.lead_id into viewer from public.webinar_registrations registration
    where registration.webinar_id=p_webinar and registration.access_token=p_token;
    if not found then return false; end if;
  else
    select lead.id into viewer
    from auth.users account
    join public.prephub_leads lead on lower(lead.email)=lower(account.email)
      and (lead.user_id is null or lead.user_id=account.id)
    left join public.lead_operations op on op.lead_id=lead.id
    where account.id=p_user and account.email_confirmed_at is not null
      and op.archived_at is null and op.deleted_at is null and op.purging_at is null
    order by lead.created_at desc,lead.id limit 1;
  end if;

  duration := coalesce(webinar.duration_seconds,webinar.duration_minutes*60);
  seconds := least(duration,greatest(0,p_seconds));
  if p_cta is not null and p_position between 0 and duration then
    select value into item from jsonb_array_elements(coalesce(webinar.settings->'timed_buttons','[]'::jsonb))
    where value->>'id'=p_cta and (value->>'at')::integer<=p_position limit 1;
    if found then
      buttons := jsonb_build_object(p_cta,jsonb_build_object('label',item->>'label','at',now()));
    end if;
  end if;

  insert into public.webinar_watch_sessions as watch(webinar_id,kind,watch_id,lead_id,watched_seconds,recorded_clicks)
  values(p_webinar,'on_demand',p_watch,viewer,seconds,buttons)
  on conflict (webinar_id,kind,watch_id) do update
  set watched_seconds=greatest(watch.watched_seconds,excluded.watched_seconds),
      recorded_clicks=excluded.recorded_clicks || watch.recorded_clicks,
      lead_id=coalesce(watch.lead_id,excluded.lead_id)
  where watch.lead_id is null or watch.lead_id=excluded.lead_id;
  return found;
end;
$$;

revoke all on function public.record_webinar_recording_progress(uuid,uuid,integer,uuid,text,integer,uuid)
from public, anon, authenticated;
grant execute on function public.record_webinar_recording_progress(uuid,uuid,integer,uuid,text,integer,uuid)
to service_role;
grant update on public.webinar_watch_sessions to service_role;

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
  order by watched.first_at desc nulls last limit 500;
end;
$function$
;

create or replace function public.webinar_public_recording_activity(p_webinar uuid)
returns table(plays bigint, measured_plays bigint, avg_percent integer)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  return query
  select count(*),count(*) filter(where s.watched_seconds>0),
    round(avg(s.watched_seconds*100.0/coalesce(w.duration_seconds,w.duration_minutes*60))
      filter(where s.watched_seconds>0))::integer
  from public.webinar_watch_sessions s
  join public.webinars w on w.id=s.webinar_id
  where s.webinar_id=p_webinar and s.kind='on_demand' and s.lead_id is null;
end;
$$;
revoke all on function public.webinar_public_recording_activity(uuid) from public,anon;
grant execute on function public.webinar_public_recording_activity(uuid) to authenticated;
