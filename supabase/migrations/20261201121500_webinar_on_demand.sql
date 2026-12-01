alter table public.webinars add column duration_seconds integer check (duration_seconds between 1 and 86400);
create unique index webinar_one_personal_link
on public.webinar_registrations(webinar_id,lead_id) where source='personal-on-demand';

create function public.issue_webinar_watch_link(p_webinar uuid,p_lead uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare token uuid;
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  insert into public.webinar_registrations(webinar_id,lead_id,email,first_name,session_at,source,access_token)
  select w.id,l.id,l.email,coalesce(l.first_name,''),now(),'personal-on-demand',gen_random_uuid()
  from public.webinars w cross join public.prephub_leads l
  where w.id=p_webinar and w.settings->>'playback'='instant' and l.id=p_lead
  on conflict (webinar_id,lead_id) where source='personal-on-demand' do update set source=excluded.source
  returning access_token into token;
  return token;
end;
$$;
revoke all on function public.issue_webinar_watch_link(uuid,uuid) from public,anon;
grant execute on function public.issue_webinar_watch_link(uuid,uuid) to authenticated;

create function public.webinar_lead_activity(p_webinar uuid default null,p_lead uuid default null)
returns table(webinar_id uuid,lead_id uuid,title text,first_name text,watched_percent integer,clicks jsonb,prephub_login_at timestamptz,attended_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_webinar is null and p_lead is null then return; end if;
  return query
  select w.id,r.lead_id,w.title,r.first_name,r.watched_percent,
    coalesce(r.tracking->'cta_clicks',case when r.cta_clicked_at is not null then jsonb_build_object('main',r.cta_clicked_at) end,'{}'::jsonb),
    case when u.last_sign_in_at>r.attended_at then u.last_sign_in_at end,r.attended_at
  from public.webinar_registrations r join public.webinars w on w.id=r.webinar_id
  left join public.prephub_leads l on l.id=r.lead_id
  left join auth.users u on u.id=l.user_id
  where (p_webinar is null or r.webinar_id=p_webinar) and (p_lead is null or r.lead_id=p_lead)
  order by r.created_at desc limit 500;
end;
$$;
revoke all on function public.webinar_lead_activity(uuid,uuid) from public,anon;
grant execute on function public.webinar_lead_activity(uuid,uuid) to authenticated;

create function public.record_webinar_instant(p_token uuid,p_seconds integer,p_cta text,p_position integer)
returns boolean language plpgsql set search_path='' as $$
declare
  r public.webinar_registrations%rowtype;
  w public.webinars%rowtype;
  duration integer;
  seen integer;
  clicks jsonb;
  item jsonb;
begin
  select * into r from public.webinar_registrations where access_token=p_token for update;
  if not found then return false; end if;
  select * into w from public.webinars where id=r.webinar_id and status='active' and settings->>'playback'='instant';
  if not found then return false; end if;
  duration := coalesce(w.duration_seconds,w.duration_minutes*60);
  seen := least(duration,greatest(0,p_seconds));
  clicks := coalesce(r.tracking->'cta_clicks','{}'::jsonb);
  if p_cta is not null and p_position between 0 and duration and not clicks ? p_cta then
    select v into item from jsonb_array_elements(coalesce(w.settings->'timed_buttons','[]'::jsonb)) v
      where v->>'id'=p_cta and (v->>'at')::integer<=p_position limit 1;
    if found then clicks := jsonb_set(clicks,array[p_cta],jsonb_build_object('label',item->>'label','at',now())); end if;
  end if;
  update public.webinar_registrations
    set attended_at=case when seen>0 then coalesce(r.attended_at,now()) else r.attended_at end,
      watched_seconds=greatest(r.watched_seconds,seen),
      watched_percent=greatest(r.watched_percent,floor(seen*100.0/duration)::integer),
      cta_clicked_at=case when clicks<>'{}'::jsonb then coalesce(r.cta_clicked_at,now()) else r.cta_clicked_at end,
      tracking=jsonb_set(r.tracking,'{cta_clicks}',clicks)
    where id=r.id;
  return true;
end;
$$;
revoke all on function public.record_webinar_instant(uuid,integer,text,integer) from public,anon,authenticated;
grant execute on function public.record_webinar_instant(uuid,integer,text,integer) to service_role;
