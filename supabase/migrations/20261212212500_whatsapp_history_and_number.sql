alter table public.wa_messages add column source text not null default 'ycloud_webhook'
  check (source in ('ycloud_webhook','old_number_web_export'));
alter table public.wa_connection add column business_phone text
  check (business_phone ~ '^[1-9][0-9]{7,14}$');
update public.wa_connection
set business_phone='13055189384', status='awaiting_setup', event_at=null;
alter table public.wa_connection alter column business_phone set not null;
-- Historical exports never open a provider service window.
update public.wa_contacts set last_inbound_at=null where last_inbound_at is not null;

alter table private.doug_approvals drop constraint doug_approvals_decision_source_check;
alter table private.doug_approvals add constraint doug_approvals_decision_source_check
  check (decision_source in ('sms','dashboard','lifestyle','owner_chat'));

create function private.wa_import_old_export(p_batch text,p_threads jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  thread jsonb;
  item jsonb;
  person public.wa_contacts;
  existing integer;
  prior public.wa_skill_sheets;
  write_count integer;
  inserted integer := 0;
  added integer := 0;
  learned integer := 0;
  learning_key text;
  next_version integer;
begin
  if p_batch !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_threads)<>'array' then
    raise exception 'Invalid WhatsApp export';
  end if;
  perform pg_advisory_xact_lock(7042560412);
  learning_key := 'old_number_web_export:' || p_batch;
  for thread in select value from jsonb_array_elements(p_threads) loop
    if length(btrim(thread->>'name')) not between 1 and 150
      or jsonb_typeof(thread->'messages')<>'array'
      or jsonb_typeof(thread->'learning')<>'object' then
      raise exception 'Invalid WhatsApp export thread';
    end if;
    select count(*) into existing from public.wa_contacts where lower(name)=lower(thread->>'name');
    if existing>1 then raise exception 'Ambiguous WhatsApp contact name'; end if;
    select * into person from public.wa_contacts where lower(name)=lower(thread->>'name') for update;
    if not found then
      insert into public.wa_contacts(name,list_group)
      values(thread->>'name','Miscellaneous') returning * into person;
      added := added+1;
    end if;
    for item in select value from jsonb_array_elements(thread->'messages') loop
      if item->>'id' !~ '^old-export:[a-f0-9]{64}$' or item->>'direction' not in ('in','out') then
        raise exception 'Invalid WhatsApp export message';
      end if;
      insert into public.wa_messages(contact_id,direction,text,wa_message_id,sent_at,source)
      values(person.id,item->>'direction',item->>'text',item->>'id',(item->>'at')::timestamptz,'old_number_web_export')
      on conflict(wa_message_id) do nothing;
      get diagnostics write_count=row_count;
      inserted := inserted+write_count;
    end loop;
    if not exists(select 1 from public.wa_learning_log where contact_id=person.id and change_summary=learning_key) then
      select * into prior from public.wa_skill_sheets
      where contact_id=person.id and list_group=person.list_group order by version desc limit 1;
      if not found then
        select * into prior from public.wa_skill_sheets
        where contact_id is null and list_group=person.list_group order by version desc limit 1;
      end if;
      next_version := case when prior.contact_id is null then 10 else prior.version+1 end;
      insert into public.wa_skill_sheets(contact_id,list_group,version,sheet_json)
      values(person.id,person.list_group,next_version,
        coalesce(prior.sheet_json,'{}'::jsonb)||jsonb_build_object('learned_from_export',thread->'learning'));
      insert into public.wa_learning_log(contact_id,from_version,to_version,change_summary)
      values(person.id,case when prior.contact_id is null then 0 else prior.version end,next_version,learning_key);
      learned := learned+1;
    end if;
  end loop;
  return jsonb_build_object('messages',inserted,'contacts_added',added,'personal_sheets',learned);
end;
$$;
revoke all on function private.wa_import_old_export(text,jsonb) from public,anon,authenticated,service_role;
