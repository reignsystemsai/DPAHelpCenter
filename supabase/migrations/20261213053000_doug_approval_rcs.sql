-- Provider configuration is private and enabled only for the verified owner tester.
create function public.doug_approval_rcs_config() returns jsonb
language sql stable security definer set search_path='' as $$
  select decrypted_secret::jsonb from vault.decrypted_secrets
  where name='doug_approval_rcs_config' limit 1;
$$;

alter table private.doug_approvals drop constraint doug_approvals_decision_source_check,
  add constraint doug_approvals_decision_source_check
    check (decision_source in ('sms','dashboard','lifestyle','owner_chat','tap','rcs'));

create function public.doug_approval_rcs_reply(p_sid text,p_token text,p_decision text) returns boolean
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  if p_sid is null or p_sid !~* '^SM[0-9a-f]{32}$'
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

revoke execute on function public.doug_approval_rcs_config(),public.doug_approval_rcs_reply(text,text,text)
  from public,anon,authenticated;
grant execute on function public.doug_approval_rcs_config(),public.doug_approval_rcs_reply(text,text,text)
  to service_role;
