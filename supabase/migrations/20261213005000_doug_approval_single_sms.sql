-- The SMS slot includes delivery attempts and unanswered delivered approvals.
create function private.doug_approval_sms_slot_occupied() returns boolean
language sql stable set search_path='' as $$
  select exists (
    select 1
    from private.doug_approval_notices n
    join private.doug_approvals a on a.id=n.approval_id
    left join public.doug_business_alerts b on b.event_key='doug-approval:'||a.id||':initial'
    where n.kind='initial' and (
      (n.resolved_at is null and n.lease_until>now())
      or (a.decision is null and a.expires_at>now() and (
        n.outcome in ('sent','uncertain') or b.sms_status in ('sent','sending','uncertain')
      ))
    )
  );
$$;

create function private.doug_approval_tap_token(p_id uuid) returns text
language sql stable set search_path='' as $$
  select translate(
    encode(substring(extensions.hmac(convert_to('doug-approval:tap:v1:'||p_id,'UTF8'),
      convert_to(s.decrypted_secret,'UTF8'),'sha256') from 1 for 16),'base64'),
    '+/=','-_')
  from vault.decrypted_secrets s where s.name='doug_approval_notice_worker_secret'
  limit 1;
$$;

create function private.doug_approval_tap_target(p_token text) returns uuid
language sql stable set search_path='' as $$
  select a.id
  from private.doug_approvals a
  join private.doug_approval_notices n on n.approval_id=a.id and n.kind='initial'
  left join public.doug_business_alerts b on b.event_key='doug-approval:'||a.id||':initial'
  where p_token ~ '^[A-Za-z0-9_-]{22}$' and a.expires_at>now()
    and ((n.lease_id is not null and n.resolved_at is null)
      or n.outcome in ('sent','uncertain') or b.sms_status in ('sent','sending','uncertain'))
    and sha256(convert_to(private.doug_approval_tap_token(a.id),'UTF8'))=sha256(convert_to(p_token,'UTF8'))
  limit 1;
$$;

create function private.doug_approval_tap_payload(p_id uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('code',a.code,'summary',a.summary,'decision',coalesce(a.decision,'PENDING'),
    'expires_at',a.expires_at,'google_reconnect',a.worker='lifestyle-contacts' and a.task_key='google-contact-reconnect-v2')
  from private.doug_approvals a where a.id=p_id and a.expires_at>now();
$$;

create or replace function public.doug_approval_notice_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  item private.doug_approval_notices;
  request private.doug_approvals;
  tap_token text;
begin
  perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
  if private.doug_approval_sms_slot_occupied() then return null; end if;

  select n.* into item from private.doug_approval_notices n
  join private.doug_approvals a on a.id=n.approval_id
  where n.kind='initial' and n.due_at<=now() and n.resolved_at is null
    and (n.lease_until is null or n.lease_until<=now())
    and a.decision is null and a.expires_at>now()
  order by n.due_at,a.created_at,a.id limit 1 for update of n skip locked;
  if not found then return null; end if;
  tap_token:=private.doug_approval_tap_token(item.approval_id);
  if tap_token is null then return null; end if;
  update private.doug_approval_notices set lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    where approval_id=item.approval_id and kind='initial' returning * into item;
  select * into strict request from private.doug_approvals where id=item.approval_id;
  return private.doug_approval_public(request)||jsonb_build_object('lease_id',item.lease_id,'kind','initial',
    'event_key','doug-approval:'||item.approval_id||':initial','tap_token',tap_token);
end;
$$;

create or replace function public.doug_approval_notice_finish(p_id uuid,p_kind text,p_lease uuid,p_outcome text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
  update private.doug_approval_notices set resolved_at=now(),outcome=p_outcome
    where approval_id=p_id and kind=p_kind and lease_id=p_lease and resolved_at is null
      and p_outcome in ('sent','failed','uncertain','suppressed');
  return found;
end;
$$;

create function public.doug_approval_sms_active_reply(p_sid text,p_decision text) returns boolean
language plpgsql security definer set search_path='' as $$
declare candidates uuid[];
begin
  if p_sid is null or p_sid !~* '^SM[0-9a-f]{32}$' or p_decision is null or p_decision not in ('YES','NO') then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
  if exists(select 1 from private.doug_approval_sms_replies where message_sid=p_sid) then return true; end if;

  select array_agg(candidate.id) into candidates
  from (
    select a.id
    from private.doug_approvals a
    join private.doug_approval_notices n on n.approval_id=a.id and n.kind='initial'
    left join public.doug_business_alerts b on b.event_key='doug-approval:'||a.id||':initial'
    where a.decision is null and a.expires_at>now()
      and (n.outcome='sent' or b.sms_status='sent')
    limit 2
  ) candidate;
  if coalesce(cardinality(candidates),0)<>1 then return false; end if;
  -- Another uncertain delivery could also have reached the phone.
  if exists(
    select 1
    from private.doug_approvals a
    join private.doug_approval_notices n on n.approval_id=a.id and n.kind='initial'
    left join public.doug_business_alerts b on b.event_key='doug-approval:'||a.id||':initial'
    where a.id<>candidates[1] and a.decision is null and a.expires_at>now()
      and (n.outcome='uncertain' or b.sms_status in ('sending','uncertain')
        or (n.resolved_at is null and n.lease_until>now()))
  ) then return false; end if;

  insert into private.doug_approval_sms_replies(message_sid,approval_id) values(p_sid,candidates[1])
    on conflict(message_sid) do nothing;
  if found then perform private.doug_approval_decide(candidates[1],p_decision,'sms',null); end if;
  return true;
end;
$$;

create function public.doug_approval_tap_view(p_token text) returns jsonb
language sql stable security definer set search_path='' as $$
  select private.doug_approval_tap_payload(private.doug_approval_tap_target(p_token));
$$;

create function public.doug_approval_tap_decide(p_token text,p_decision text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  if p_decision is null or p_decision not in ('YES','NO') then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
  target:=private.doug_approval_tap_target(p_token);
  if target is null then return null; end if;
  perform private.doug_approval_decide(target,p_decision,'sms',null);
  return private.doug_approval_tap_payload(target);
end;
$$;

revoke execute on function private.doug_approval_sms_slot_occupied(),private.doug_approval_tap_token(uuid),
  private.doug_approval_tap_target(text),private.doug_approval_tap_payload(uuid) from public,anon,authenticated,service_role;
revoke execute on function public.doug_approval_sms_active_reply(text,text),public.doug_approval_tap_view(text),
  public.doug_approval_tap_decide(text,text) from public,anon,authenticated;
grant execute on function public.doug_approval_sms_active_reply(text,text),public.doug_approval_tap_view(text),
  public.doug_approval_tap_decide(text,text) to service_role;

update private.doug_approval_notices set resolved_at=now(),outcome='suppressed'
where kind='reminder' and resolved_at is null;

-- Skip network dispatch while an approval owns the slot. Preserve the active flag.
select cron.alter_job(jobid,command:=$worker$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='doug_approval_worker_url' limit 1),
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',s.decrypted_secret),
    body:='{"action":"dispatch_notices"}'::jsonb,timeout_milliseconds:=15000
  )
  from vault.decrypted_secrets s where s.name='doug_approval_notice_worker_secret'
    and exists(select 1 from vault.decrypted_secrets where name='doug_approval_worker_url')
    and not private.doug_approval_sms_slot_occupied()
    and exists(
      select 1 from private.doug_approval_notices n join private.doug_approvals a on a.id=n.approval_id
      where n.kind='initial' and n.due_at<=now() and n.resolved_at is null
        and (n.lease_until is null or n.lease_until<=now()) and a.decision is null and a.expires_at>now()
    );
$worker$)
from cron.job where jobname='doug-approval-notice-worker';

-- PREPHUB's signed Twilio handler already sends only messages from Doug's
-- number to this RPC. Keep the original handler for every other owner reply.
alter function public.owner_sms_multi_reply(text,text,text) rename to owner_sms_multi_reply_legacy;
alter function public.owner_sms_multi_reply_legacy(text,text,text) set schema private;
revoke execute on function private.owner_sms_multi_reply_legacy(text,text,text) from public,anon,authenticated,service_role;

create function public.owner_sms_multi_reply(p_sid text,p_body text,p_kind text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare answer text:=upper(regexp_replace(p_body,'^[[:space:]]+|[[:space:]]+$','','g'));
begin
  if p_kind='MESSAGE' and answer in ('YES','NO') then
    perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
    if not exists(select 1 from private.owner_sms_reminder_log where provider_sid=p_sid)
      and public.doug_approval_sms_active_reply(p_sid,answer) then
      return jsonb_build_object('handled',true);
    end if;
  end if;
  return private.owner_sms_multi_reply_legacy(p_sid,p_body,p_kind);
end;
$$;

revoke execute on function public.owner_sms_multi_reply(text,text,text) from public,anon,authenticated;
grant execute on function public.owner_sms_multi_reply(text,text,text) to service_role;
