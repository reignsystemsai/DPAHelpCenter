drop index private.owner_sms_one_reply_target;
create sequence private.owner_sms_reply_code_seq;
alter table private.owner_sms_reminders
  add column reply_code bigint not null default nextval('private.owner_sms_reply_code_seq'::regclass),
  add column external_key text,
  add column custom_body text,
  add column send_at timestamptz[];
create unique index owner_sms_reply_code on private.owner_sms_reminders(reply_code);
create unique index owner_sms_external_key on private.owner_sms_reminders(external_key);
create index owner_sms_open_schedule on private.owner_sms_reminders(next_at)
  where done_at is null and canceled_at is null;
revoke all on sequence private.owner_sms_reply_code_seq from public, anon, authenticated;

create table private.owner_sms_bridge_auth (
  enabled boolean primary key default true check (enabled),
  token_hash text not null check (token_hash ~ '^[a-f0-9]{64}$')
);
alter table private.owner_sms_bridge_auth enable row level security;
revoke all on private.owner_sms_bridge_auth from public,anon,authenticated,service_role;

create function public.owner_sms_bridge_validate(p_hash text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from private.owner_sms_bridge_auth where enabled and token_hash=p_hash);
$$;
revoke all on function public.owner_sms_bridge_validate(text) from public,anon,authenticated,service_role;
grant execute on function public.owner_sms_bridge_validate(text) to service_role;

create function public.owner_sms_lifestyle_add(p_key text, p_body text, p_due timestamptz, p_send_at timestamptz[])
returns uuid language plpgsql security definer set search_path='' as $$
declare reminder uuid; first_at timestamptz;
begin
  if not private.owner_sms_allowed() then raise exception 'Owner SMS unavailable' using errcode='42501'; end if;
  if p_key is null or p_key !~ '^lifestyle-[a-z0-9-]{4,72}$' or p_body is null
    or char_length(trim(p_body)) not between 1 and 145 or p_body ~ '[[:cntrl:]]'
    or p_due is null or not isfinite(p_due) or p_due <= now() or p_due > now()+interval '180 days'
    or cardinality(p_send_at) is null or cardinality(p_send_at) not between 1 and 4
    or exists (select from unnest(p_send_at) t where t is null or not isfinite(t) or t >= p_due)
  then raise exception 'Invalid owner reminder' using errcode='22023'; end if;
  select id into reminder from private.owner_sms_reminders
    where external_key=p_key and custom_body=trim(p_body) and due_at=p_due and send_at=p_send_at;
  if reminder is not null then return reminder; end if;
  select min(t) into first_at from unnest(p_send_at) t where t >= now()-interval '1 minute';
  if first_at is null then raise exception 'No future reminder dates' using errcode='22023'; end if;
  insert into private.owner_sms_reminders(task,due_at,next_at,external_key,custom_body,send_at)
    values(left(trim(p_body),120),p_due,private.owner_sms_send_time(first_at,p_due),p_key,trim(p_body),p_send_at)
    on conflict (external_key) do nothing returning id into reminder;
  if reminder is null then
    select id into reminder from private.owner_sms_reminders
      where external_key=p_key and custom_body=trim(p_body) and due_at=p_due and send_at=p_send_at;
    if reminder is null then raise exception 'Reminder key already used' using errcode='23505'; end if;
  end if;
  return reminder;
end;
$$;

create function public.owner_sms_lifestyle_status(p_keys text[])
returns jsonb language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key',external_key,'done',done_at is not null)), '[]'::jsonb)
  from private.owner_sms_reminders
  where cardinality(p_keys) between 1 and 20 and external_key=any(p_keys);
$$;

create function private.owner_sms_claim_due(p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  reminder private.owner_sms_reminders%rowtype;
  attempt uuid;
  body text;
  current_at timestamptz := now();
  next_milestone timestamptz;
begin
  if not pg_try_advisory_xact_lock(760232151) then return null; end if;
  update private.owner_sms_reminder_log set status='uncertain'
    where kind='send' and status='sending' and at<current_at-interval '2 minutes';
  update private.owner_sms_reminders set awaiting_reply=false where awaiting_reply and due_at<=current_at;
  if not private.owner_sms_allowed() then return null; end if;
  select * into reminder from private.owner_sms_reminders
    where done_at is null and canceled_at is null and due_at>current_at and next_at<=current_at
      and (p_key is null or external_key=p_key)
    order by next_at,due_at,created_at,id limit 1;
  if not found then return null; end if;
  if private.owner_sms_send_time(current_at,reminder.due_at)>current_at then
    update private.owner_sms_reminders set next_at=private.owner_sms_send_time(current_at,reminder.due_at)
      where id=reminder.id;
    return null;
  end if;

  if reminder.send_at is not null then
    select min(t) into next_milestone from unnest(reminder.send_at) t where t>current_at;
    next_milestone := coalesce(next_milestone, reminder.due_at);
  else
    select min(t) into next_milestone from private.owner_sms_milestones(reminder.due_at) t where t>current_at;
    next_milestone := least(current_at+interval '2 hours',next_milestone);
  end if;
  update private.owner_sms_reminders set awaiting_reply=true,
    next_at=private.owner_sms_send_time(next_milestone,reminder.due_at) where id=reminder.id;
  body := coalesce(reminder.custom_body,'Reminder: '||reminder.task||' due '||
    to_char(reminder.due_at at time zone 'America/New_York','Mon FMDD, YYYY "at" FMHH12:MI AM')||' ET.')
    || ' Reply YES ' || reminder.reply_code || ' to mark this item done.';
  insert into private.owner_sms_reminder_log(reminder_id,kind,body,status)
    values(reminder.id,'send',body,'sending') returning id into attempt;
  return jsonb_build_object('attempt',attempt,'body',body);
end;
$$;

create or replace function public.owner_sms_reminder_claim()
returns jsonb language sql security definer set search_path='' as $$
  select private.owner_sms_claim_due(null);
$$;

create function public.owner_sms_lifestyle_claim(p_key text)
returns jsonb language sql security definer set search_path='' as $$
  select case when p_key ~ '^lifestyle-[a-z0-9-]{4,72}$' then private.owner_sms_claim_due(p_key) end;
$$;

create function public.owner_sms_multi_reply(p_sid text,p_body text,p_kind text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  answer text := upper(trim(p_body));
  parts text[];
  reminder private.owner_sms_reminders%rowtype;
  active_count integer;
  status text;
begin
  perform pg_advisory_xact_lock(760232151);
  if exists(select from private.owner_sms_reminder_log where provider_sid=p_sid) then return jsonb_build_object('handled',true); end if;
  if p_kind<>'MESSAGE' then return jsonb_build_object('handled',false); end if;
  parts := regexp_match(answer,'^(YES|NO)(?:[[:space:]]+([0-9]{1,18}))?$');
  if parts is null then return jsonb_build_object('handled',false); end if;
  if parts[2] is not null then
    select * into reminder from private.owner_sms_reminders where reply_code=parts[2]::bigint
      and awaiting_reply and done_at is null and canceled_at is null and due_at>now();
  else
    select count(*) into active_count from private.owner_sms_reminders
      where awaiting_reply and done_at is null and canceled_at is null and due_at>now();
    if active_count=1 then
      select * into reminder from private.owner_sms_reminders
        where awaiting_reply and done_at is null and canceled_at is null and due_at>now();
    end if;
  end if;
  status := case when reminder.id is not null and parts[1]='YES' then 'done'
                 when reminder.id is not null then 'follow_up'
                 when active_count>1 then 'reply_code_required'
                 else 'no_open_reminder' end;
  insert into private.owner_sms_reminder_log(reminder_id,kind,body,status,provider_sid)
    values(reminder.id,'reply',left(p_body,1600),status,p_sid);
  if status='done' then
    update private.owner_sms_reminders set done_at=now(),awaiting_reply=false where id=reminder.id;
  elsif status='follow_up' and reminder.send_at is null then
    update private.owner_sms_reminders set next_at=private.owner_sms_send_time(now()+interval '2 hours',due_at)
      where id=reminder.id;
  end if;
  return jsonb_build_object('handled',true,'ambiguous',status='reply_code_required');
end;
$$;

revoke all on function private.owner_sms_claim_due(text),
  public.owner_sms_lifestyle_add(text,text,timestamptz,timestamptz[]),
  public.owner_sms_lifestyle_status(text[]), public.owner_sms_lifestyle_claim(text),
  public.owner_sms_multi_reply(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.owner_sms_lifestyle_add(text,text,timestamptz,timestamptz[]),
  public.owner_sms_lifestyle_status(text[]), public.owner_sms_lifestyle_claim(text),
  public.owner_sms_multi_reply(text,text,text) to service_role;
