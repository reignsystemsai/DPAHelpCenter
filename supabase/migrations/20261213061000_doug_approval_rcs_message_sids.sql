-- RCS uses either form of Twilio Message SID. SMS-only adapters still require SM.
alter table private.doug_approval_sms_replies drop constraint doug_approval_sms_replies_message_sid_check,
  add constraint doug_approval_sms_replies_message_sid_check check (message_sid ~* '^(SM|MM)[0-9a-f]{32}$');

create or replace function public.doug_approval_rcs_reply(p_sid text,p_token text,p_decision text) returns boolean
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  if p_sid is null or p_sid !~* '^(SM|MM)[0-9a-f]{32}$'
    or p_decision is null or p_decision not in ('YES','NO') then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
  if exists (select 1 from private.doug_approval_sms_replies where message_sid=p_sid) then return false; end if;
  target:=private.doug_approval_tap_target(p_token);
  if target is null then return false; end if;
  perform 1 from private.doug_approvals where id=target and decision is null and expires_at>now() for update;
  if not found then return false; end if;
  insert into private.doug_approval_sms_replies(message_sid,approval_id) values(p_sid,target)
    on conflict(message_sid) do nothing;
  if not found then return false; end if;
  return private.doug_approval_decide(target,p_decision,'rcs',null)->>'decision'=p_decision;
end;
$$;

