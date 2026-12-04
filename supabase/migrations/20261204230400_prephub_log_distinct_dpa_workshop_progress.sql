create function private.prephub_log_dpa_workshop_progress()
returns trigger language plpgsql set search_path='' as $$
declare duration integer; watched numeric;
begin
 if new.lead_id is null or coalesce(new.watched_seconds,0)<=0 then return new; end if;
 select coalesce(nullif(w.duration_seconds,0),w.duration_minutes*60)
   into duration from public.webinars w join public.prephub_autopilot_settings s on s.id and s.dpa_webinar=w.id
   join public.prephub_leads l on l.id=new.lead_id and l.nurture_track='dpa' where w.id=new.webinar_id;
 if duration is null or duration<=0 then return new; end if;
 watched:=least(100,round(new.watched_seconds::numeric*100/duration,2));
 insert into public.prephub_workflow_events(lead_id,event_key,event_type,data)
 values(new.lead_id,'dpa-workshop:'||new.lead_id||':'||new.webinar_id,'dpa_workshop_watched',
   jsonb_build_object('watched_percent',watched,'watched_seconds',new.watched_seconds,'webinar_id',new.webinar_id))
 on conflict(event_key) do update set data=excluded.data
 where coalesce((public.prephub_workflow_events.data->>'watched_percent')::numeric,0)<watched;
 return new;
end;
$$;
create trigger prephub_log_dpa_workshop_progress after insert or update of watched_seconds on public.webinar_watch_sessions
for each row execute function private.prephub_log_dpa_workshop_progress();
