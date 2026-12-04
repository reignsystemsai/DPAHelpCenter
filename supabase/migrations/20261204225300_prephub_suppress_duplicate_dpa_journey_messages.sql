create function private.prephub_skip_legacy_dpa_email()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.channel='email' and new.step_key in ('dpa-welcome','ready','application')
   and public.prephub_dpa_journey_in_scope(new.lead_id) and new.status='pending' then
  new.status:='canceled';
  new.detail:='Replaced by the DPA readiness journey';
 end if;
 return new;
end;
$$;
create trigger prephub_skip_legacy_dpa_email before insert or update of status on public.prephub_autopilot_jobs
for each row execute function private.prephub_skip_legacy_dpa_email();

create function private.prephub_skip_legacy_dpa_sms()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.kind in ('ready','dpa_start','dpa_resume') and new.lead_id is not null
   and public.prephub_dpa_journey_in_scope(new.lead_id) and new.status='queued' then
  new.status:='canceled';
  new.detail:='Replaced by the DPA readiness journey';
 end if;
 return new;
end;
$$;
create trigger prephub_skip_legacy_dpa_sms before insert or update of status on private.prephub_sms_queue
for each row execute function private.prephub_skip_legacy_dpa_sms();

create function private.prephub_skip_legacy_dpa_audit_email()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.channel='email' and new.purpose='next_step' and new.event_key like 'next-step:%'
   and public.prephub_dpa_journey_in_scope(new.lead_id) and new.status='pending' then
  new.status:='blocked';
  new.detail:='Replaced by the DPA readiness journey';
 end if;
 return new;
end;
$$;
create trigger prephub_skip_legacy_dpa_audit_email before insert or update of status on public.prephub_audit_outbox
for each row execute function private.prephub_skip_legacy_dpa_audit_email();
