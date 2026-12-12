alter table public.wa_contacts add column last_inbound_at timestamptz;
alter table public.wa_contacts drop constraint wa_contacts_list_group_check;
alter table public.wa_contacts add constraint wa_contacts_list_group_check check (list_group in
  ('Special 1','Special 2','Family','Neighbors','Business','Notifications','Miscellaneous',
   'Friends','Cartagena Amigos','Someone New','Networking','Services','Unknown')) not valid;
create unique index wa_special_one_contact on public.wa_contacts(list_group)
  where list_group in ('Special 1','Special 2');

do $$
begin
  if (select count(*) from public.wa_contacts where list_group='Partner') <> 2
     or (select count(*) from public.wa_contacts where list_group='Partner'
          and lower(name) in ('mi mujer','to')) <> 2 then
    raise exception 'Unexpected Special contact mapping';
  end if;
end;
$$;
update public.wa_contacts set list_group=case lower(name) when 'mi mujer' then 'Special 1' else 'Special 2' end
where list_group='Partner';
alter table public.wa_contacts validate constraint wa_contacts_list_group_check;

-- Relabel the two personal histories, and remove the explicitly retired shared sheet.
alter table public.wa_skill_sheets disable trigger wa_append_only;
update public.wa_skill_sheets s set list_group=c.list_group,
  sheet_json=case when s.version=10 and c.list_group='Special 1'
    then s.sheet_json-'response_window'-'boundaries'-'language'-'examples'
    when s.version=10 then s.sheet_json-'response_window'-'boundaries'-'language'
    else s.sheet_json end
from public.wa_contacts c where s.contact_id=c.id and s.list_group='Partner'
  and c.list_group in ('Special 1','Special 2');
delete from public.wa_skill_sheets where list_group='Partner' and contact_id is null;
alter table public.wa_skill_sheets enable trigger wa_append_only;
alter table public.wa_skill_sheets add constraint wa_special_sheet_requires_contact
check (list_group <> 'Partner' and (list_group not in ('Special 1','Special 2') or contact_id is not null));

update public.wa_contacts c set last_inbound_at=latest.sent_at
from (select contact_id,max(sent_at) as sent_at from public.wa_messages where direction='in' group by contact_id) latest
where c.id=latest.contact_id;

create table public.wa_send_log (
  tap_id uuid primary key,
  draft_id uuid not null references public.wa_drafts(id),
  owner_actor text not null check(length(owner_actor) between 1 and 200),
  tapped_at timestamptz not null,
  recorded_at timestamptz not null default clock_timestamp(),
  route text not null check(route in ('api','manual','none')),
  status text not null check(status in ('reserved','submitted','failed','uncertain','handoff','echo_confirmed','not_ready','closed_window')),
  provider_id text,
  checked_at timestamptz
);
create unique index wa_one_api_attempt_in_flight on public.wa_send_log(draft_id)
where route='api' and status in ('reserved','submitted','uncertain');
create index wa_send_draft_history on public.wa_send_log(draft_id,tapped_at desc);
alter table public.wa_send_log enable row level security;
revoke all on public.wa_send_log from public,anon,authenticated,service_role;
grant select on public.wa_send_log to authenticated,service_role;
create policy owner_read on public.wa_send_log for select to authenticated
  using ((select lower(auth.jwt()->>'email'))='drtglobal@gmail.com');

create function public.wa_send_gate() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.doug_approvals where worker='whatsapp-assistant'
    and task_key='phase1-ycloud-free' and decision='YES')
    and exists(select 1 from public.wa_connection where status='connected');
$$;

create function public.wa_reserve_tap(
  p_draft uuid,p_revision integer,p_tap uuid,p_actor text,p_tapped_at timestamptz,p_edit text,p_api_ready boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  d public.wa_drafts;
  c public.wa_contacts;
  logged public.wa_send_log;
  chosen text;
  reply text;
  stamp timestamptz := clock_timestamp();
begin
  if p_tap is null or p_actor is null or length(p_actor) not between 1 and 200
    or p_tapped_at is null or p_tapped_at not between stamp-interval '60 seconds' and stamp+interval '5 seconds' then
    return jsonb_build_object('status','invalid_tap');
  end if;
  select * into d from public.wa_drafts where id=p_draft for update;
  if not found then return jsonb_build_object('status','refresh'); end if;
  select * into logged from public.wa_send_log where tap_id=p_tap;
  if found then
    if (logged.draft_id,logged.owner_actor) is distinct from (p_draft,p_actor) then
      return jsonb_build_object('status','invalid_tap');
    end if;
    return jsonb_build_object('status',case when logged.status in ('reserved','uncertain') then 'uncertain' else logged.status end);
  end if;
  if d.revision<>p_revision or d.status not in ('pending','redo','edited') or d.draft_text is null then
    return jsonb_build_object('status','refresh');
  end if;
  if exists(select 1 from public.wa_send_log where draft_id=d.id and route='api' and status in ('reserved','submitted','uncertain')) then
    return jsonb_build_object('status','uncertain');
  end if;
  select * into strict c from public.wa_contacts where id=d.contact_id;
  if c.excluded or c.phone is null or c.list_group not in ('Special 1','Special 2','Family','Neighbors','Business') then
    return jsonb_build_object('status','not_ready');
  end if;
  reply := coalesce(btrim(p_edit),d.draft_text);
  if length(reply) not between 1 and 1200 then return jsonb_build_object('status','invalid_tap'); end if;

  if c.last_inbound_at is null or c.last_inbound_at>stamp or c.last_inbound_at<=stamp-interval '24 hours' then
    chosen := 'handoff';
  elsif p_api_ready is true and public.wa_send_gate() then
    chosen := 'reserved';
  else
    chosen := 'not_ready';
  end if;
  insert into public.wa_send_log(tap_id,draft_id,owner_actor,tapped_at,route,status)
  values(p_tap,d.id,p_actor,p_tapped_at,
    case chosen when 'reserved' then 'api' when 'handoff' then 'manual' else 'none' end,chosen);

  if chosen='not_ready' then return jsonb_build_object('status',chosen); end if;
  update public.wa_drafts set revision=revision+1,draft_text=reply,
    status=case when p_edit is null then status else 'edited' end,
    opened_at=case when chosen='handoff' then stamp end
  where id=d.id;
  return jsonb_build_object('status',chosen,'phone',c.phone,'text',reply,
    'closes_at',c.last_inbound_at+interval '24 hours');
end;
$$;

create function public.wa_finish_tap(p_tap uuid,p_status text,p_provider text) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  d uuid;
  logged public.wa_send_log;
begin
  if p_status not in ('submitted','failed','uncertain','closed_window') or p_status is null or
    (p_status='submitted' and (p_provider is null or length(p_provider) not between 1 and 500)) then return false; end if;
  select draft_id into d from public.wa_send_log where tap_id=p_tap;
  if not found then return false; end if;
  perform 1 from public.wa_drafts where id=d for update;
  update public.wa_send_log set status=p_status,provider_id=p_provider,checked_at=clock_timestamp()
    where tap_id=p_tap and route='api' and status='reserved' returning * into logged;
  if not found then return false; end if;
  if p_status='submitted' then
    update public.wa_drafts set status='sent',final_text=draft_text where id=d;
  elsif p_status='closed_window' then
    update public.wa_drafts set opened_at=clock_timestamp() where id=d;
  end if;
  return true;
end;
$$;

create function private.wa_log_manual_echo() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.status <> 'sent' and new.status='sent' and new.opened_at is not null then
    update public.wa_send_log set status='echo_confirmed',checked_at=clock_timestamp()
    where tap_id=(select tap_id from public.wa_send_log
      where draft_id=new.id and status in ('handoff','closed_window') order by tapped_at desc limit 1);
  end if;
  return new;
end;
$$;
create trigger wa_log_manual_echo after update of status on public.wa_drafts
for each row execute function private.wa_log_manual_echo();

revoke all on function public.wa_send_gate(),public.wa_reserve_tap(uuid,integer,uuid,text,timestamptz,text,boolean),
  public.wa_finish_tap(uuid,text,text) from public,anon,authenticated;
grant execute on function public.wa_send_gate(),public.wa_reserve_tap(uuid,integer,uuid,text,timestamptz,text,boolean),
  public.wa_finish_tap(uuid,text,text) to service_role;

create or replace function public.wa_ingest(p_event jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  person public.wa_contacts;
  seed public.wa_contacts;
  message uuid;
  mode text := p_event->>'kind';
  number text := p_event->>'phone';
  label text := nullif(left(btrim(p_event->>'name'),150),'');
  event_time timestamptz := (p_event->>'at')::timestamptz;
begin
  if mode='disconnect' then
    update public.wa_connection set status='disconnected',event_at=event_time
    where event_at is null or event_at<=event_time;
    if found then
      insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
      values('wa-connection:'||extract(epoch from event_time)::bigint,'blocked','WhatsApp Assistant',
        'WhatsApp connection dropped.','Open Messages to review the connection.','logged')
      on conflict do nothing;
    end if;
    return null;
  end if;
  if mode not in ('in','out','contact','activity') or number !~ '^[1-9][0-9]{7,14}$' or number is null then
    return null;
  end if;
  update public.wa_connection set status='connected',event_at=event_time where event_at is null or event_at<event_time;
  perform pg_advisory_xact_lock(hashtextextended(number,2026));
  select * into person from public.wa_contacts where phone=number;
  if mode='contact' and label is not null and (person.id is null or person.list_group='Unknown') then
    -- Only the owner's synced address book can claim a seeded identity by name.
    select * into seed from public.wa_contacts where phone is null and lower(name)=lower(label) for update;
    if seed.id is not null then
      if person.last_inbound_at is not null then
        update public.wa_contacts set last_inbound_at=person.last_inbound_at where id=seed.id;
      end if;
      if person.id is not null then
        if seed.excluded or seed.list_group not in ('Special 1','Special 2','Family','Neighbors','Business') then
          delete from public.wa_messages where contact_id=person.id;
        else
          update public.wa_messages set contact_id=seed.id where contact_id=person.id;
        end if;
        delete from public.wa_contacts where id=person.id;
      end if;
      update public.wa_contacts set phone=number where id=seed.id returning * into person;
    elsif person.id is not null then
      update public.wa_contacts set name=label where id=person.id returning * into person;
    end if;
  end if;
  if person.id is null then
    insert into public.wa_contacts(name,phone) values(coalesce(label,'+'||number),number)
      on conflict(phone) do nothing returning * into person;
    if person.id is null then
      select * into strict person from public.wa_contacts where phone=number;
    end if;
  end if;
  if mode='contact' then
    if not person.excluded and person.list_group in ('Special 1','Special 2','Family','Neighbors','Business') then
      select id into message from public.wa_messages where contact_id=person.id and direction='in' order by sent_at desc limit 1;
      if message is not null then
        perform private.wa_ensure_personal(person.id,person.list_group);
        insert into public.wa_drafts(contact_id,message_id) values(person.id,message) on conflict do nothing;
      end if;
    end if;
    return message;
  end if;
  if person.excluded then return null; end if;
  if mode in ('in','activity') and event_time<=now()+interval '5 seconds' then
    update public.wa_contacts set last_inbound_at=greatest(last_inbound_at,event_time) where id=person.id;
  end if;
  if mode='activity' then return null; end if;
  if person.list_group in ('Notifications','Miscellaneous','Friends','Cartagena Amigos','Someone New','Networking','Services') then
    return null;
  end if;
  insert into public.wa_messages(contact_id,direction,text,wa_message_id,sent_at)
  values(person.id,mode,p_event->>'text',p_event->>'id',event_time)
  on conflict(wa_message_id) do nothing returning id into message;
  if mode='out' then
    if message is not null then
      -- Only an exact app echo may mark a handoff sent; newer messages never close another thread.
      update public.wa_drafts set status='sent',final_text=p_event->>'text'
      where id=(select id from public.wa_drafts where contact_id=person.id
        and status in ('pending','edited','redo') and opened_at<=event_time+interval '3 seconds'
        and opened_at>=event_time-interval '24 hours' and draft_text=p_event->>'text'
        order by opened_at desc limit 1);
    end if;
    return null;
  end if;
  if message is null then
    select m.id into message from public.wa_messages m
    where m.wa_message_id=p_event->>'id' and m.contact_id=person.id and m.direction='in';
  end if;
  if person.list_group='Unknown' then
    if not exists(select 1 from private.doug_approvals
      where worker='whatsapp-assistant' and task_key='classify:'||person.id) then
      perform public.doug_approval_create('whatsapp-assistant','classify:'||person.id,
        'release_business_feature','Choose a group for a new WhatsApp contact in Lifestyle 6 → Messages.','routine');
    end if;
    return null;
  end if;
  perform private.wa_ensure_personal(person.id,person.list_group);
  insert into public.wa_drafts(contact_id,message_id) values(person.id,message) on conflict do nothing;
  return message;
end;
$$;

create or replace function public.wa_store_draft(p_message uuid,p_revision integer,p_text text,p_why text,p_flags text[],p_redo boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.wa_drafts set draft_text=p_text,why=p_why,flags=p_flags,
    revision=revision+1,status=case when p_redo then 'redo' else 'pending' end,opened_at=null
  where message_id=p_message and revision=p_revision and status in ('pending','redo','edited')
    and (p_redo or draft_text is null)
    and not exists(select 1 from public.wa_send_log attempt
      where attempt.draft_id=wa_drafts.id and attempt.route='api'
        and attempt.status in ('reserved','submitted','uncertain'));
  return found;
end;
$$;
