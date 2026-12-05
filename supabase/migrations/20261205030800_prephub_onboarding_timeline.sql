create function private.prephub_welcome_application_activity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.lead_communications
    (lead_id,channel,direction,provider,provider_message_id,template_key,subject,status,occurred_at,metadata)
  values(new.lead_id,'system','internal','prephub_web','application-audit:'||new.id,
    'prephub_application_'||new.event,
    case new.event when 'created' then 'Application started' else 'Application saved' end,
    'completed',new.occurred_at,jsonb_build_object('event',new.event));
  return new;
end;
$$;
create trigger prephub_welcome_application_activity
after insert on public.prephub_application_audit for each row
when (new.event in ('created','saved')) execute function private.prephub_welcome_application_activity();

create function private.prephub_welcome_watch_activity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.lead_id is null or new.watched_seconds<=0 then return new; end if;
  if not exists(select from public.prephub_autopilot_settings a where a.id
    and new.webinar_id=coalesce(a.intro_webinar,a.dpa_webinar)) then return new; end if;
  insert into public.lead_communications
    (lead_id,channel,direction,provider,provider_message_id,template_key,subject,summary,status,metadata)
  values(new.lead_id,'system','internal','prephub_web','welcome-watch:'||new.webinar_id||':'||new.watch_id,
    'prephub_welcome_video_watch','Getting Started video watched',
    new.watched_seconds||' seconds watched','completed',jsonb_build_object('watched_seconds',new.watched_seconds))
  on conflict(provider,provider_message_id) where provider_message_id is not null
    do update set summary=excluded.summary,metadata=excluded.metadata;
  return new;
end;
$$;
create trigger prephub_welcome_watch_activity
after insert or update of watched_seconds on public.webinar_watch_sessions for each row
execute function private.prephub_welcome_watch_activity();
