create function private.prephub_filter_passive_journey_alert()
returns trigger language plpgsql set search_path='' as $$
declare message text;
begin
 if new.channel not in ('email','sms') or new.purpose not in ('ready','reply')
    or coalesce(new.status,'pending')<>'pending' or new.lead_id is null then return new; end if;
 if not public.prephub_dpa_journey_in_scope(new.lead_id) or private.prephub_report_cohort(new.lead_id) then return new; end if;
 if new.purpose='ready'
    and (new.event_key like 'ready:%' or new.event_key like 'webinar-75:%' or new.event_key like 'application-click:%') then
   return null;
 end if;
 if new.purpose='reply' and new.event_key ~ '^reply:[0-9a-f-]{36}$' then
   select c.summary into message from public.lead_communications c where c.id::text=split_part(new.event_key,':',2)
     and c.lead_id=new.lead_id and c.direction='inbound';
   if found and message is not null and message !~* '(please.*(doug|person|human|specialist)|doug|real person|actual person|human|agent|specialist|persona|asesor)' then return null; end if;
 end if;
 return new;
end;
$$;
create trigger prephub_filter_passive_journey_alert before insert on public.prephub_audit_outbox
for each row execute function private.prephub_filter_passive_journey_alert();

create function private.prephub_filter_passive_journey_sms_forward()
returns trigger language plpgsql set search_path='' as $$
declare message text;
begin
 if new.kind<>'owner_forward' or new.lead_id is null or not public.prephub_dpa_journey_in_scope(new.lead_id)
    or private.prephub_report_cohort(new.lead_id) or new.event_key !~ '^owner-forward:[0-9a-f-]{36}$' then return new; end if;
 select c.summary into message from public.lead_communications c where c.id::text=split_part(new.event_key,':',2)
   and c.lead_id=new.lead_id and c.direction='inbound';
 if found and message is not null and message !~* '(please.*(doug|person|human|specialist)|doug|real person|actual person|human|agent|specialist|persona|asesor)' then return null; end if;
 return new;
end;
$$;
create trigger prephub_filter_passive_journey_sms_forward before insert on private.prephub_sms_queue
for each row execute function private.prephub_filter_passive_journey_sms_forward();

create function private.prephub_skip_enrolled_dpa_call_task()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.step_key='ready-call' and new.channel='call' and new.status='pending'
    and public.prephub_dpa_journey_in_scope(new.lead_id) then
  new.status:='canceled';
  new.detail:='Self-serve DPA journey';
 end if;
 return new;
end;
$$;
create trigger prephub_skip_enrolled_dpa_call_task before insert or update of status on public.prephub_autopilot_jobs
for each row execute function private.prephub_skip_enrolled_dpa_call_task();
