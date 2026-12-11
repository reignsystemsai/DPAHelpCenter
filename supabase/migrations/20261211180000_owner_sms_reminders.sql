create table private.owner_sms_reminders (
  id uuid primary key default gen_random_uuid(),
  task text not null check (char_length(task) between 1 and 120),
  due_at timestamptz not null,
  next_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  done_at timestamptz,
  canceled_at timestamptz,
  awaiting_reply boolean not null default false
);
create unique index owner_sms_one_reply_target
  on private.owner_sms_reminders (awaiting_reply) where awaiting_reply;

create table private.owner_sms_reminder_log (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid references private.owner_sms_reminders(id),
  at timestamptz not null default now(),
  kind text not null check (kind in ('send','reply')),
  body text not null,
  status text not null,
  provider_sid text unique
);
create index owner_sms_log_reminder on private.owner_sms_reminder_log(reminder_id,at desc);
alter table private.owner_sms_reminders enable row level security;
alter table private.owner_sms_reminder_log enable row level security;
revoke all on private.owner_sms_reminders,private.owner_sms_reminder_log from public,anon,authenticated;

create function private.owner_sms_allowed() returns boolean
language sql stable set search_path='' as $$
  select exists (
    select from private.prephub_owner_test_allowlist
    where phone='+16892828783' and 'sms'=any(channels)
  ) and not exists (
    select from private.prephub_sms_suppression where phone='+16892828783' and stopped
  ) and not exists (
    select from public.prephub_phone_suppressions where phone='+16892828783'
  );
$$;

create function private.owner_sms_send_time(p_at timestamptz,p_due timestamptz)
returns timestamptz language sql stable set search_path='' as $$
  select case
    when local_at::date=local_due::date then p_at
    when local_at::time<time '09:00' then
      (local_at::date+time '09:00') at time zone 'America/New_York'
    when local_at::time>=time '21:00' then
      (local_at::date+1+case when local_at::date+1=local_due::date then time '00:00' else time '09:00' end)
        at time zone 'America/New_York'
    else p_at end
  from (select p_at at time zone 'America/New_York' local_at,
               p_due at time zone 'America/New_York' local_due) t;
$$;

create function private.owner_sms_milestones(p_due timestamptz)
returns setof timestamptz language sql stable set search_path='' as $$
  select local_at at time zone 'America/New_York'
  from (select p_due at time zone 'America/New_York' as due) t
  cross join lateral (values (t.due::date-3+time '09:00'),(t.due::date-1+time '09:00'),
    (least(t.due::date+time '09:00',greatest(t.due::date::timestamp,t.due-interval '2 hours')))) v(local_at);
$$;

create function public.owner_sms_manager_add(p_task text,p_due timestamp)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  due timestamptz := p_due at time zone 'America/New_York';
  task_name text := trim(regexp_replace(p_task,'[[:space:]]+',' ','g'));
  reminder uuid;
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if due is null or not isfinite(due) or due<=now() then raise exception 'Enter a future Eastern deadline'; end if;
  if task_name is null or char_length(task_name) not between 1 and 120 then raise exception 'Enter a task up to 120 characters'; end if;
  insert into private.owner_sms_reminders(task,due_at,next_at,created_by)
    values(task_name,due,private.owner_sms_send_time(greatest(now(),
      (select min(t) from private.owner_sms_milestones(due) t)),due),auth.uid())
    returning id into reminder;
  return reminder;
end;
$$;

create function public.owner_sms_manager_cancel(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(760232151);
  update private.owner_sms_reminders set canceled_at=now(),awaiting_reply=false
    where id=p_id and done_at is null and canceled_at is null and due_at>now();
end;
$$;

create function public.owner_sms_manager_list()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  return jsonb_build_object('reminders',coalesce((
    select jsonb_agg(to_jsonb(r)) from (
      select id,task,due_at,next_at,awaiting_reply,
        case when done_at is not null then 'Done' when canceled_at is not null then 'Canceled'
          when due_at<=now() then 'Past due' else 'Open' end as status
      from private.owner_sms_reminders
      order by (done_at is null and canceled_at is null and due_at>now()) desc,
        awaiting_reply desc, greatest(created_at,coalesce(done_at,canceled_at)) desc
    ) r
  ),'[]'::jsonb),'log',coalesce((
    select jsonb_agg(to_jsonb(e)) from (
      select l.reminder_id,l.at,l.kind,l.body,l.status,r.task
      from private.owner_sms_reminder_log l left join private.owner_sms_reminders r on r.id=l.reminder_id
      order by l.at desc limit 200
    ) e
  ),'[]'::jsonb));
end;
$$;

create function public.owner_sms_reminder_claim()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  reminder private.owner_sms_reminders%rowtype;
  attempt uuid;
  message text;
  current_at timestamptz := now();
  next_milestone timestamptz;
begin
  if not pg_try_advisory_xact_lock(760232151) then return null; end if;
  update private.owner_sms_reminder_log set status='uncertain'
    where kind='send' and status='sending' and at<current_at-interval '2 minutes';
  update private.owner_sms_reminders set awaiting_reply=false where awaiting_reply and due_at<=current_at;
  if not private.owner_sms_allowed() then return null; end if;

  select * into reminder from private.owner_sms_reminders
    where awaiting_reply;
  if not found then
    select * into reminder from private.owner_sms_reminders
      where done_at is null and canceled_at is null and due_at>current_at and next_at<=current_at
      order by due_at,created_at,id limit 1;
  end if;
  if reminder.id is null or reminder.next_at>current_at then return null; end if;
  if private.owner_sms_send_time(current_at,reminder.due_at)>current_at then
    update private.owner_sms_reminders set next_at=private.owner_sms_send_time(current_at,reminder.due_at)
      where id=reminder.id;
    return null;
  end if;

  select min(t) into next_milestone from private.owner_sms_milestones(reminder.due_at) t where t>current_at;
  update private.owner_sms_reminders set awaiting_reply=true,
    next_at=private.owner_sms_send_time(least(current_at+interval '2 hours',next_milestone),reminder.due_at)
    where id=reminder.id;
  message := 'Reminder: '||reminder.task||' due '||
    to_char(reminder.due_at at time zone 'America/New_York','Mon FMDD, YYYY "at" FMHH12:MI AM')||
    ' ET. Done? Reply YES or NO.';
  insert into private.owner_sms_reminder_log(reminder_id,kind,body,status)
    values(reminder.id,'send',message,'sending') returning id into attempt;
  return jsonb_build_object('attempt',attempt,'body',message);
end;
$$;

create function public.owner_sms_reminder_can_dispatch(p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.owner_sms_allowed() and exists (
    select from private.owner_sms_reminder_log l join private.owner_sms_reminders r on r.id=l.reminder_id
    where l.id=p_id and l.kind='send' and l.status='sending' and l.at>now()-interval '1 minute'
      and r.awaiting_reply and r.done_at is null and r.canceled_at is null and r.due_at>now()
      and private.owner_sms_send_time(now(),r.due_at)=now()
  );
$$;

create function public.owner_sms_reminder_send_status(p_id uuid,p_sid text,p_status text)
returns void language plpgsql security definer set search_path='' as $$
declare reminder uuid;
begin
  perform pg_advisory_xact_lock(760232151);
  if p_status not in ('accepted','sending','queued','sent','delivered','undelivered','failed','canceled','uncertain') then return; end if;
  update private.owner_sms_reminder_log set
    provider_sid=coalesce(provider_sid,p_sid),status=p_status
    where id=p_id and kind='send' and (provider_sid is null or provider_sid=p_sid)
      and status not in ('delivered','undelivered','failed','canceled')
      and (p_status not in ('accepted','queued','sending','uncertain') or status in ('sending','uncertain'))
    returning reminder_id into reminder;
  if p_status in ('failed','undelivered','canceled') and reminder is not null and not exists (
    select from private.owner_sms_reminder_log where reminder_id=reminder and kind='send'
      and status in ('accepted','sending','queued','sent','delivered','uncertain')
  ) then
    update private.owner_sms_reminders set awaiting_reply=false where id=reminder and awaiting_reply;
  end if;
end;
$$;

create function public.owner_sms_reminder_reply(p_sid text,p_body text,p_kind text default 'MESSAGE')
returns boolean language plpgsql security definer set search_path='' as $$
declare reminder uuid; answer text := case when p_kind='MESSAGE' then upper(trim(p_body)) else p_kind end;
begin
  perform pg_advisory_xact_lock(760232151);
  if exists(select from private.owner_sms_reminder_log where provider_sid=p_sid) then return true; end if;
  select id into reminder from private.owner_sms_reminders where awaiting_reply and due_at>now();
  if reminder is null and answer not in ('YES','NO') then return false; end if;

  insert into private.owner_sms_reminder_log(reminder_id,kind,body,status,provider_sid)
    values(reminder,'reply',left(p_body,1600),
      case when reminder is null then 'no_open_reminder'
           when answer='YES' then 'done' when answer='NO' then 'follow_up'
           when p_kind in ('STOP','START','HELP') then lower(p_kind) else 'unrecognized' end,p_sid);

  if answer='YES' then
    update private.owner_sms_reminders set done_at=now(),awaiting_reply=false where id=reminder;
  elsif answer='NO' then
    update private.owner_sms_reminders set next_at=private.owner_sms_send_time(now()+interval '2 hours',due_at)
      where id=reminder;
  end if;
  return true;
end;
$$;

revoke all on function public.owner_sms_manager_add(text,timestamp),public.owner_sms_manager_cancel(uuid),
  public.owner_sms_manager_list(),public.owner_sms_reminder_claim(),public.owner_sms_reminder_can_dispatch(uuid),
  public.owner_sms_reminder_send_status(uuid,text,text),public.owner_sms_reminder_reply(text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_sms_manager_add(text,timestamp),public.owner_sms_manager_cancel(uuid),
  public.owner_sms_manager_list() to authenticated;
grant execute on function public.owner_sms_reminder_claim(),public.owner_sms_reminder_can_dispatch(uuid),
  public.owner_sms_reminder_send_status(uuid,text,text),public.owner_sms_reminder_reply(text,text,text) to service_role;
