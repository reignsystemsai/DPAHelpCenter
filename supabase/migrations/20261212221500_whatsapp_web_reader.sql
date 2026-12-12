alter table public.wa_messages drop constraint wa_messages_source_check;
alter table public.wa_messages add constraint wa_messages_source_check
  check (source in ('ycloud_webhook','old_number_web_export','whatsapp_web_reader'));
alter table public.wa_connection alter column business_phone drop not null;
update public.wa_connection set business_phone=null,status='awaiting_setup',event_at=null;
update public.wa_contacts set last_inbound_at=null where last_inbound_at is not null;

create or replace function public.wa_send_gate() returns boolean
language sql stable security definer set search_path='' as $$ select false $$;
revoke execute on function public.wa_reserve_tap(uuid,integer,uuid,text,timestamptz,text,boolean),
  public.wa_finish_tap(uuid,text,text) from service_role;
revoke execute on function public.wa_ingest(jsonb) from service_role;

create table private.wa_web_reader (
  id boolean primary key default true check(id),
  pairing_hash text,
  pairing_expires timestamptz,
  token_hash text,
  start_at timestamptz,
  last_seen_at timestamptz
);
insert into private.wa_web_reader default values;
create table private.wa_web_chat_links (
  chat_key text primary key,
  contact_id uuid not null references public.wa_contacts(id),
  linked_at timestamptz not null default now()
);
alter table private.wa_web_reader enable row level security;
alter table private.wa_web_chat_links enable row level security;
revoke all on private.wa_web_reader,private.wa_web_chat_links from public,anon,authenticated,service_role;

create function public.wa_web_pair_issue(p_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_hash !~ '^[a-f0-9]{64}$' or p_hash is null then return false; end if;
  update private.wa_web_reader set pairing_hash=p_hash,pairing_expires=now()+interval '10 minutes' where id;
  return found;
end;
$$;

create function public.wa_web_pair_exchange(p_hash text,p_token_hash text) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz;
begin
  if p_token_hash !~ '^[a-f0-9]{64}$' or p_token_hash is null then return null; end if;
  update private.wa_web_reader
    set pairing_hash=null,pairing_expires=null,token_hash=p_token_hash,
      start_at=date_trunc('minute',now())+interval '1 minute',last_seen_at=now()
    where id and pairing_hash=p_hash and pairing_expires>now()
    returning start_at into stamp;
  return stamp;
end;
$$;

create function public.wa_web_local_status() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('status',case when start_at is null then 'awaiting_setup'
    when last_seen_at>now()-interval '30 minutes' then 'connected' else 'offline' end)
  from private.wa_web_reader where id;
$$;

create function private.wa_web_resolve_chat(p_key text,p_name text,p_group text) returns public.wa_contacts
language plpgsql set search_path='' as $$
declare
  person public.wa_contacts;
  matches integer;
  observed_phone text;
begin
  if p_key is null or p_key !~ '^[1-9][0-9]{5,24}@(c\.us|s\.whatsapp\.net|lid)$'
    or p_name is null or length(btrim(p_name)) not between 1 and 150
    or p_group is null or p_group not in ('Special 1','Special 2','Family','Neighbors','Business') then return null; end if;
  observed_phone := case when p_key like '%@c.us' or p_key like '%@s.whatsapp.net'
    then split_part(p_key,'@',1) end;
  if observed_phone !~ '^[1-9][0-9]{7,14}$' then observed_phone:=null; end if;
  perform pg_advisory_xact_lock(hashtextextended(lower(btrim(p_name)),20261212));
  select c.* into person from private.wa_web_chat_links links join public.wa_contacts c on c.id=links.contact_id
    where links.chat_key=p_key;
  if not found then
    select count(*) into matches from public.wa_contacts c where lower(c.name)=lower(btrim(p_name));
    if matches>1 then return null; end if;
    select * into person from public.wa_contacts c where lower(c.name)=lower(btrim(p_name)) for update;
    if not found then
      if p_group in ('Special 1','Special 2') then return null; end if;
      if observed_phone is not null and exists(select 1 from public.wa_contacts where phone=observed_phone) then return null; end if;
      insert into public.wa_contacts(name,list_group,phone) values(btrim(p_name),p_group,observed_phone)
        returning * into person;
    end if;
    if exists(select 1 from private.wa_web_chat_links where contact_id=person.id and chat_key<>p_key) then return null; end if;
  end if;
  if person.excluded or person.list_group='Notifications'
    or (person.list_group='Miscellaneous' and (
      exists(select 1 from private.wa_web_chat_links where contact_id=person.id)
      or not exists(select 1 from public.wa_messages where contact_id=person.id and source='old_number_web_export')))
    or (person.list_group in ('Special 1','Special 2') and person.list_group<>p_group)
    or (person.list_group<>p_group and p_group in ('Special 1','Special 2'))
    or (person.phone is not null and observed_phone is not null and person.phone<>observed_phone)
    or (observed_phone is not null and exists(select 1 from public.wa_contacts where phone=observed_phone and id<>person.id))
    then return null; end if;
  if person.list_group<>p_group or (person.phone is null and observed_phone is not null) then
    update public.wa_contacts set list_group=p_group,phone=coalesce(phone,observed_phone)
      where id=person.id returning * into person;
  end if;
  insert into private.wa_web_chat_links(chat_key,contact_id) values(p_key,person.id) on conflict do nothing;
  if not exists(select 1 from private.wa_web_chat_links where chat_key=p_key and contact_id=person.id) then return null; end if;
  perform private.wa_ensure_personal(person.id,person.list_group);
  return person;
end;
$$;

create function public.wa_web_ingest(p_hash text,p_events jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  current_reader private.wa_web_reader;
  item jsonb;
  person public.wa_contacts;
  message_id uuid;
  stamp timestamptz;
  body text;
  direction text;
  key text;
  ids jsonb := '[]'::jsonb;
begin
  select * into current_reader from private.wa_web_reader where id and token_hash=p_hash for update;
  if not found then return null; end if;
  if jsonb_typeof(p_events)<>'array' or jsonb_array_length(p_events)>20 then
    raise exception 'Invalid WhatsApp reader batch';
  end if;
  update private.wa_web_reader set last_seen_at=now() where id;
  for item in select value from jsonb_array_elements(p_events) loop
    stamp:=(item->>'at')::timestamptz;
    body:=item->>'text';
    direction:=item->>'direction';
    if stamp is null or stamp<current_reader.start_at or stamp>now()+interval '2 minutes'
      or direction is null or direction not in ('in','out') or body is null
      or length(btrim(body)) not between 1 and 12000 then continue; end if;
    person:=private.wa_web_resolve_chat(item->>'chat',item->>'name',item->>'group');
    if person.id is null then continue; end if;
    key:='web:'||encode(sha256(convert_to(jsonb_build_array(item->>'chat',extract(epoch from stamp),body)::text,'UTF8')),'hex');
    insert into public.wa_messages(contact_id,direction,text,wa_message_id,sent_at,source)
    values(person.id,direction,body,key,stamp,'whatsapp_web_reader')
    on conflict(wa_message_id) do nothing returning id into message_id;
    if message_id is null then
      if direction='in' then
        select m.id into message_id from public.wa_messages m join public.wa_drafts d on d.message_id=m.id
        where m.wa_message_id=key and m.contact_id=person.id and d.draft_text is null and d.status='pending';
        if message_id is not null then ids:=ids||to_jsonb(message_id); end if;
      end if;
    elsif direction='in' then
      insert into public.wa_drafts(contact_id,message_id) values(person.id,message_id) on conflict do nothing;
      ids:=ids||to_jsonb(message_id);
    else
      update public.wa_drafts set status='sent',final_text=body
      where id=(select d.id from public.wa_drafts d where d.contact_id=person.id
        and d.status in ('pending','edited','redo') and d.opened_at is not null
        and d.opened_at<=stamp+interval '1 minute' and d.opened_at>=stamp-interval '24 hours'
        and d.draft_text=body order by d.opened_at desc limit 1);
    end if;
  end loop;
  return jsonb_build_object('pending',ids,'start_at',current_reader.start_at);
end;
$$;

create function public.wa_web_open(p_id uuid,p_revision integer,p_tap uuid,p_actor text,p_edit text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare row_data public.wa_drafts; number text; stamp timestamptz:=clock_timestamp();
begin
  if p_tap is null or p_actor is null or length(p_actor) not between 1 and 200
     or p_edit is not null and length(btrim(p_edit)) not between 1 and 1200 then return null; end if;
  select * into row_data from public.wa_drafts where id=p_id and revision=p_revision
    and status in ('pending','edited','redo') and draft_text is not null for update;
  if not found then return null; end if;
  select phone into number from public.wa_contacts where id=row_data.contact_id and not excluded
    and list_group in ('Special 1','Special 2','Family','Neighbors','Business');
  if number is null then return jsonb_build_object('status','missing_phone'); end if;
  insert into public.wa_send_log(tap_id,draft_id,owner_actor,tapped_at,route,status)
    values(p_tap,row_data.id,p_actor,stamp,'manual','handoff') on conflict do nothing;
  if not found then return null; end if;
  update public.wa_drafts set revision=revision+1,draft_text=coalesce(btrim(p_edit),draft_text),
    status=case when p_edit is null then status else 'edited' end,opened_at=stamp where id=p_id returning * into row_data;
  return jsonb_build_object('status','handoff','phone',number,'text',row_data.draft_text);
end;
$$;

create function public.wa_web_bind_phone(p_draft uuid,p_phone text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_phone is null or p_phone !~ '^[1-9][0-9]{7,14}$' then return false; end if;
  update public.wa_contacts c set phone=p_phone
    where c.phone is null and not c.excluded and c.list_group in ('Special 1','Special 2','Family','Neighbors','Business')
      and exists(select 1 from public.wa_drafts d where d.id=p_draft and d.contact_id=c.id);
  return found;
exception when unique_violation then return false;
end;
$$;

create function public.wa_owner_approvals(p_id uuid default null,p_decision text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_id is not null then
    if p_decision not in ('YES','NO') or p_decision is null then return null; end if;
    return private.doug_approval_decide(p_id,p_decision,'lifestyle',null);
  end if;
  return (select coalesce(jsonb_agg(item),'[]'::jsonb) from (
    select private.doug_approval_public(request) as item from private.doug_approvals request
    order by (request.decision is null and request.expires_at>now()) desc,request.created_at desc limit 100
  ) listing);
end;
$$;

create function private.wa_web_reader_alert() returns void
language sql security definer set search_path='' as $$
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
  select 'wa-web-offline:'||extract(epoch from last_seen_at)::bigint,'blocked','WhatsApp Assistant',
    'Reader offline','Open WhatsApp Web in your paired Chrome window.','logged'
  from private.wa_web_reader where id and token_hash is not null and last_seen_at<=now()-interval '30 minutes'
  on conflict do nothing;
$$;
revoke all on function private.wa_web_reader_alert(),private.wa_web_resolve_chat(text,text,text)
  from public,anon,authenticated,service_role;
select cron.schedule('wa-web-reader-offline','* * * * *','select private.wa_web_reader_alert();');
revoke all on function public.wa_web_pair_issue(text),public.wa_web_pair_exchange(text,text),public.wa_web_local_status(),
  public.wa_web_ingest(text,jsonb),public.wa_web_open(uuid,integer,uuid,text,text),public.wa_owner_approvals(uuid,text),public.wa_web_bind_phone(uuid,text)
  from public,anon,authenticated;
grant execute on function public.wa_web_pair_issue(text),public.wa_web_pair_exchange(text,text),public.wa_web_local_status(),
  public.wa_web_ingest(text,jsonb),public.wa_web_open(uuid,integer,uuid,text,text),public.wa_owner_approvals(uuid,text),public.wa_web_bind_phone(uuid,text)
  to service_role;
