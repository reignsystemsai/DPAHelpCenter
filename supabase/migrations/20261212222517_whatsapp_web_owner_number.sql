-- The paired browser is the reader for Doug's current WhatsApp Business account.
-- Historical messages and skill-sheet versions are not part of account configuration.
update public.wa_connection set business_phone='16892828783',status='awaiting_setup',event_at=null where singleton;

alter table private.wa_web_reader add column paired_owner_phone text;
update private.wa_web_reader
set pairing_hash=null,pairing_expires=null,token_hash=null,start_at=null,last_seen_at=null where id;

alter table public.wa_contacts add constraint wa_contacts_exclude_owner_phones
  check (phone not in ('16892828783','13055189384'));

create or replace function public.wa_web_pair_exchange(p_hash text,p_token_hash text) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz;
begin
  if p_token_hash !~ '^[a-f0-9]{64}$' or p_token_hash is null then return null; end if;
  update private.wa_web_reader r
    set pairing_hash=null,pairing_expires=null,token_hash=p_token_hash,
      paired_owner_phone=c.business_phone,
      start_at=date_trunc('minute',now())+interval '1 minute',last_seen_at=now()
    from public.wa_connection c
    where r.id and c.singleton and c.business_phone is not null
      and r.pairing_hash=p_hash and r.pairing_expires>now()
    returning start_at into stamp;
  return stamp;
end;
$$;

create or replace function public.wa_web_local_status() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('status',case when start_at is null or r.paired_owner_phone is distinct from c.business_phone then 'awaiting_setup'
    when last_seen_at>now()-interval '30 minutes' then 'connected' else 'offline' end,
    'business_phone',c.business_phone)
  from private.wa_web_reader r cross join public.wa_connection c where r.id and c.singleton;
$$;

create or replace function public.wa_web_ingest(p_hash text,p_events jsonb)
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
  select r.* into current_reader
  from private.wa_web_reader r join public.wa_connection c
    on c.singleton and c.business_phone=r.paired_owner_phone
  where r.id and r.token_hash=p_hash for update of r;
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
    -- Owner numbers aren't draft recipients. A linked ID is never treated as a phone.
    if item->>'chat' ~ '^(16892828783|13055189384)@(c[.]us|s[.]whatsapp[.]net)$' then continue; end if;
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

create or replace function public.wa_web_bind_phone(p_draft uuid,p_phone text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_phone is null or p_phone !~ '^[1-9][0-9]{7,14}$' or p_phone in ('16892828783','13055189384') then return false; end if;
  update public.wa_contacts c set phone=p_phone
    where c.phone is null and not c.excluded and c.list_group in ('Special 1','Special 2','Family','Neighbors','Business')
      and exists(select 1 from public.wa_drafts d where d.id=p_draft and d.contact_id=c.singleton);
  return found;
exception when unique_violation then return false;
end;
$$;
