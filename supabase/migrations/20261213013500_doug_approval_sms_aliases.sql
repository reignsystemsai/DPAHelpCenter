-- A reply held for an ambiguous or unconfirmed delivery must not act on a later card.
alter table private.doug_approval_sms_replies alter column approval_id drop not null;

create or replace function public.owner_sms_multi_reply(p_sid text,p_body text,p_kind text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  answer text:=upper(regexp_replace(p_body,'^[[:space:]]+|[[:space:]]+$','','g'));
  decision text;
begin
  if p_kind='MESSAGE' and p_sid ~* '^SM[0-9a-f]{32}$' then
    if answer in ('YES','Y','APPROVED','APPROVE','OK') or answer ~ '^👍[🏻🏼🏽🏾🏿]?️?$' then
      decision:='YES';
    elsif answer in ('NO','N','DENIED','DENY','NOT APPROVED') then
      decision:='NO';
    end if;
  end if;
  if decision is not null then
    perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
    if exists(select 1 from private.doug_approval_sms_replies where message_sid=p_sid)
      or exists(select 1 from private.doug_worker_tickets where source='sms' and source_event=p_sid) then
      return jsonb_build_object('handled',true);
    end if;
    if not exists(select 1 from private.owner_sms_reminder_log where provider_sid=p_sid) then
      if public.doug_approval_sms_active_reply(p_sid,decision) then
        return jsonb_build_object('handled',true);
      end if;
      if private.doug_approval_sms_slot_occupied() then
        insert into private.doug_approval_sms_replies(message_sid,approval_id) values(p_sid,null)
          on conflict(message_sid) do nothing;
        return jsonb_build_object('handled',true);
      end if;
    end if;
  end if;
  return private.owner_sms_multi_reply_legacy(p_sid,p_body,p_kind);
end;
$$;
