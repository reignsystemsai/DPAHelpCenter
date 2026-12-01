create table public.webinar_watch_sessions (
  webinar_id uuid not null references public.webinars(id) on delete cascade,
  kind text not null check (kind in ('on_demand','live')),
  watch_id uuid not null,
  started_at timestamptz not null default now(),
  primary key (webinar_id,kind,watch_id)
);
alter table public.webinar_watch_sessions enable row level security;
revoke all on public.webinar_watch_sessions from public,anon,authenticated;
grant select on public.webinar_watch_sessions to authenticated;
grant select,insert on public.webinar_watch_sessions to service_role;
create policy manager_reads_webinar_watch_sessions
  on public.webinar_watch_sessions for select to authenticated using ((select private.is_manager()));

-- Preserve recorded play activity from older personal links. Direct visits never had playback records.
insert into public.webinar_watch_sessions(webinar_id,kind,watch_id,started_at)
select r.webinar_id,'on_demand',r.id,r.attended_at
from public.webinar_registrations r
join public.webinars w on w.id=r.webinar_id
where w.settings->>'playback'='instant' and r.attended_at is not null and r.watched_seconds>0;

create function public.webinar_watch_totals()
returns table(webinar_id uuid,on_demand bigint,live bigint)
language sql stable security invoker set search_path='' as $$
  select s.webinar_id,count(*) filter(where s.kind='on_demand'),count(*) filter(where s.kind='live')
  from public.webinar_watch_sessions s
  group by s.webinar_id;
$$;
revoke all on function public.webinar_watch_totals() from public,anon;
grant execute on function public.webinar_watch_totals() to authenticated;

create function public.record_webinar_watch_session(p_webinar uuid,p_kind text,p_watch uuid,p_room uuid,p_invite uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if p_kind='on_demand' then
    if not exists(select 1 from public.webinars
      where id=p_webinar and status='active' and settings->>'playback'='instant'
      and (video_path is not null or video_url is not null)) then return false; end if;
  elsif p_kind='live' then
    if not exists(select 1 from public.webinar_live_rooms r join public.webinars w on w.id=r.webinar_id
      where r.webinar_id=p_webinar and r.invite_key=p_invite and r.session_id=p_room and r.state='live'
      and r.lease_until>now() and w.status<>'archived') then return false; end if;
  else return false;
  end if;

  insert into public.webinar_watch_sessions(webinar_id,kind,watch_id)
  values(p_webinar,p_kind,p_watch) on conflict do nothing;
  return true;
end;
$$;
revoke all on function public.record_webinar_watch_session(uuid,text,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.record_webinar_watch_session(uuid,text,uuid,uuid,uuid) to service_role;
