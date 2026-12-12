create table public.wa_contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 150),
  excluded boolean not null default false,
  phone text unique check (phone ~ '^[1-9][0-9]{7,14}$'),
  list_group text not null default 'Unknown' check (list_group in
    ('Partner','Family','Neighbors','Business','Notifications','Miscellaneous','Friends','Cartagena Amigos','Someone New','Networking','Services','Unknown')),
  language text not null default 'mirror' check (language in ('en','es','mirror')),
  created_at timestamptz not null default now()
);
create unique index wa_seed_name on public.wa_contacts(lower(name)) where phone is null;
create table public.wa_skill_sheets (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references public.wa_contacts(id),
  list_group text not null,
  version integer not null check (version>0),
  sheet_json jsonb not null check (jsonb_typeof(sheet_json)='object'),
  created_at timestamptz not null default now(),
  unique nulls not distinct (list_group,contact_id,version)
);
create table public.wa_messages (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.wa_contacts(id),
  direction text not null check (direction in ('in','out')),
  text text not null check (char_length(text) between 1 and 12000),
  wa_message_id text not null unique check (length(wa_message_id) between 1 and 600),
  sent_at timestamptz not null,
  unique(id,contact_id)
);
create index wa_thread on public.wa_messages(contact_id,sent_at desc);
create table public.wa_drafts (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null,
  message_id uuid not null unique,
  foreign key (message_id,contact_id) references public.wa_messages(id,contact_id),
  draft_text text check (length(draft_text)<=1200),
  why text check (length(why)<=180),
  flags text[] not null default '{}' check (flags <@ array['money','date','gift','location','decision']::text[]),
  status text not null default 'pending' check (status in ('pending','sent','redo','edited','ignored')),
  final_text text,
  revision integer not null default 0,
  opened_at timestamptz,
  created_at timestamptz not null default now()
);
create index wa_draft_inbox on public.wa_drafts(created_at desc) where status in ('pending','redo','edited');
create table public.wa_learning_log (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.wa_contacts(id),
  from_version integer not null,
  to_version integer not null check (to_version>from_version),
  change_summary text not null
);
create table public.wa_connection (
  singleton boolean primary key default true check(singleton),
  status text not null default 'awaiting_setup' check (status in ('awaiting_setup','connected','disconnected')),
  event_at timestamptz
);
insert into public.wa_connection default values;

do $$
declare t text;
begin
  foreach t in array array['wa_contacts','wa_skill_sheets','wa_messages','wa_drafts','wa_learning_log','wa_connection'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
    execute format('grant select on public.%I to authenticated,service_role',t);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select lower(auth.jwt()->>''email'')) = ''drtglobal@gmail.com'')',t);
  end loop;
end;
$$;
create function private.wa_reject_sheet_mutation() returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'Skill sheets are append-only';
end;
$$;
create trigger wa_append_only before update or delete on public.wa_skill_sheets
for each row execute function private.wa_reject_sheet_mutation();

create function private.wa_ensure_personal(p_contact uuid,p_group text) returns void
language sql set search_path='' as $$
  insert into public.wa_skill_sheets(contact_id,list_group,version,sheet_json)
  select p_contact,p_group,10,s.sheet_json
  from public.wa_skill_sheets s where s.contact_id is null and s.list_group=p_group
    and not exists(select 1 from public.wa_skill_sheets p where p.contact_id=p_contact and p.list_group=p_group)
  order by s.version desc limit 1
  on conflict do nothing;
$$;

create function public.wa_ingest(p_event jsonb) returns uuid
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
  if mode not in ('in','out','contact') or number !~ '^[1-9][0-9]{7,14}$' or number is null then
    return null;
  end if;
  update public.wa_connection set status='connected',event_at=event_time where event_at is null or event_at<event_time;
  perform pg_advisory_xact_lock(hashtextextended(number,2026));
  select * into person from public.wa_contacts where phone=number;
  if mode='contact' and label is not null and (person.id is null or person.list_group='Unknown') then
    -- Only the owner's synced address book can claim a seeded identity by name.
    select * into seed from public.wa_contacts where phone is null and lower(name)=lower(label) for update;
    if seed.id is not null then
      if person.id is not null then
        if seed.excluded or seed.list_group not in ('Partner','Family','Neighbors','Business') then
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
    if not person.excluded and person.list_group in ('Partner','Family','Neighbors','Business') then
      select id into message from public.wa_messages where contact_id=person.id and direction='in' order by sent_at desc limit 1;
      if message is not null then
        perform private.wa_ensure_personal(person.id,person.list_group);
        insert into public.wa_drafts(contact_id,message_id) values(person.id,message) on conflict do nothing;
      end if;
    end if;
    return message;
  end if;
  if person.excluded then return null; end if;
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

create function public.wa_bridge_allowed(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
  select p_key ~ '^[A-Za-z0-9_-]{43}$' and exists(select 1 from vault.decrypted_secrets
    where name='wa_lifestyle_bridge_digest' and decrypted_secret=encode(sha256(convert_to(p_key,'UTF8')),'hex'));
$$;

create function public.wa_classify(p_contact uuid,p_group text) returns uuid
language plpgsql security definer set search_path='' as $$
declare found_message uuid;
begin
  update public.wa_contacts set list_group=p_group where id=p_contact and list_group='Unknown' and not excluded;
  if not found then return null; end if;
  if p_group in ('Partner','Family','Neighbors','Business') then
    perform private.wa_ensure_personal(p_contact,p_group);
    select id into found_message from public.wa_messages
      where contact_id=p_contact and direction='in' order by sent_at desc limit 1;
    if found_message is not null then
      insert into public.wa_drafts(contact_id,message_id) values(p_contact,found_message) on conflict do nothing;
    end if;
  else
    delete from public.wa_messages where contact_id=p_contact;
  end if;
  return found_message;
end;
$$;

create function public.wa_open_draft(p_id uuid,p_revision integer,p_edit text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare row_data public.wa_drafts; number text;
begin
  update public.wa_drafts
  set draft_text=coalesce(p_edit,draft_text),status=case when p_edit is null then status else 'edited' end,
      opened_at=now(),revision=revision+1
  where id=p_id and revision=p_revision and status in ('pending','redo','edited')
    and draft_text is not null and (p_edit is null or length(btrim(p_edit)) between 1 and 1200)
  returning * into row_data;
  if not found then return null; end if;
  select phone into number from public.wa_contacts where id=row_data.contact_id;
  return jsonb_build_object('phone',number,'text',row_data.draft_text);
end;
$$;
create function public.wa_store_draft(p_message uuid,p_revision integer,p_text text,p_why text,p_flags text[],p_redo boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.wa_drafts set draft_text=p_text,why=p_why,flags=p_flags,
    revision=revision+1,status=case when p_redo then 'redo' else 'pending' end,opened_at=null
  where message_id=p_message and revision=p_revision and status in ('pending','redo','edited')
    and (p_redo or draft_text is null);
  return found;
end;
$$;
revoke all on function public.wa_ingest(jsonb),public.wa_bridge_allowed(text),public.wa_classify(uuid,text),
  public.wa_open_draft(uuid,integer,text),public.wa_store_draft(uuid,integer,text,text,text[],boolean)
  from public,anon,authenticated;
grant execute on function public.wa_ingest(jsonb),public.wa_bridge_allowed(text),public.wa_classify(uuid,text),
  public.wa_open_draft(uuid,integer,text),public.wa_store_draft(uuid,integer,text,text,text[],boolean)
  to service_role;
