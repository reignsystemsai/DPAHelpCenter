create function private.prephub_audit_hot_signal()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  event_key text;
  purpose text;
  signal text;
  person record;
begin
  if tg_table_name='lead_communications' then
    if new.direction<>'inbound' or new.channel not in ('email','sms')
      or new.metadata->>'test'='true' or (new.channel='sms' and new.metadata->>'keyword' is distinct from 'MESSAGE') then return new; end if;
    -- The existing SMS inbox also forwards the full message. Avoid two text alerts for it.
    if new.channel='sms' then
      insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
      values('reply:'||new.id,new.lead_id,'email','reply','New PREPHUB reply','A PREPHUB lead replied. Open the Manager inbox to respond.')
      on conflict(event_key,channel) do nothing;
      return new;
    end if;
    event_key:='reply:'||new.id; purpose:='reply'; signal:='replied. Open their lead record to respond.';
  elsif tg_table_name='prephub_applications' then
    if new.submitted_at is null or (tg_op='UPDATE' and old.submitted_at is not null) then return new; end if;
    event_key:='submitted:'||new.lead_id; purpose:='submitted'; signal:='submitted a DPA application.';
  else
    if coalesce(new.result->>'transfer_requested_at',new.result#>>'{transfer,requested_at}',new.result->>'handoff_requested') is null
      or coalesce(new.result->>'handoff_requested','') in ('false','no') and new.result->>'transfer_requested_at' is null
      then return new; end if;
    event_key:='handoff:'||new.id; purpose:='handoff'; signal:='asked to speak with Doug.';
  end if;
  select first_name,last_name into person from public.prephub_leads where id=new.lead_id and assessment#>>'{manychat,is_test}' is distinct from 'true';
  if not found then return new; end if;
  perform private.prephub_audit_alert(event_key,new.lead_id,purpose,'PREPHUB follow-up for Doug',
    coalesce(nullif(btrim(concat_ws(' ',person.first_name,person.last_name)),''),'A lead')||' '||signal);
  return new;
end;
$$;
create trigger prephub_audit_inbound_reply after insert on public.lead_communications for each row execute function private.prephub_audit_hot_signal();
create trigger prephub_audit_application_submitted after insert or update of submitted_at on public.prephub_applications
  for each row execute function private.prephub_audit_hot_signal();
create trigger prephub_audit_requested_handoff after update of result on public.daisy_crm_actions
  for each row when (new.kind='call') execute function private.prephub_audit_hot_signal();
