create table public.prephub_dot_ig_agent_thread (
  contact_id text primary key check (contact_id ~ '^[0-9]{1,30}$'),
  revision bigint not null default 0,
  history jsonb not null default '[]'::jsonb check (jsonb_typeof(history) = 'array'),
  fields jsonb not null default '{}'::jsonb check (jsonb_typeof(fields) = 'object'),
  opener_sent boolean not null default false,
  handoff boolean not null default false,
  timer_started_at timestamptz,
  sms_offered_at timestamptz,
  sms_offer_lead uuid,
  sms_offer_phone text,
  last_inbound_at timestamptz
);

alter table public.prephub_dot_ig_agent_thread enable row level security;
revoke all on public.prephub_dot_ig_agent_thread from public, anon, authenticated;
grant select, insert, update on public.prephub_dot_ig_agent_thread to service_role;

create table private.prephub_dot_inbound_events (
  contact_id text not null references public.prephub_dot_ig_agent_thread(contact_id) on delete cascade,
  event_key text not null,
  primary key(contact_id,event_key)
);
alter table private.prephub_dot_inbound_events enable row level security;
revoke all on private.prephub_dot_inbound_events from public, anon, authenticated;

create function private.prephub_dot_sms_target(p_contact text)
returns table(lead_id uuid, phone text)
language sql stable security definer set search_path = '' as $$
  with matches as (
    select l.id, private.prephub_e164(l.phone) as phone
    from public.prephub_leads l
    left join public.lead_operations o on o.lead_id = l.id
    where l.assessment #>> '{manychat,manychat_contact_id}' = p_contact
      and coalesce(l.assessment #>> '{manychat,is_test}', 'false') <> 'true'
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  )
  select m.id, m.phone from matches m
  where (select count(*) from matches) = 1
    and m.phone ~ '^\+1[2-9][0-9]{9}$'
    and not exists (select 1 from private.prephub_sms_suppression s where s.phone=m.phone and s.stopped)
    and not exists (select 1 from public.prephub_phone_suppressions s where s.phone=m.phone)
    and not exists (
      select 1 from public.prephub_leads l
      left join public.lead_operations o on o.lead_id=l.id
      where l.id<>m.id and private.prephub_e164(l.phone)=m.phone
        and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    );
$$;
revoke all on function private.prephub_dot_sms_target(text) from public, anon, authenticated;

create function public.prephub_dot_sms_context(p_contact text)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from private.prephub_dot_sms_target(p_contact)) then 'unavailable'
    when exists (
      select 1 from private.prephub_dot_sms_target(p_contact) t
      join private.prephub_sms_instagram_consent c on c.lead_id=t.lead_id and c.phone=t.phone
      where c.contact_id=p_contact
    ) then 'recorded'
    when exists (
      select 1 from public.prephub_dot_ig_agent_thread t
      where t.contact_id=p_contact and t.sms_offered_at > now() - interval '24 hours'
    ) then 'pending'
    else 'available'
  end;
$$;
revoke all on function public.prephub_dot_sms_context(text) from public, anon, authenticated;
grant execute on function public.prephub_dot_sms_context(text) to service_role;

create function public.prephub_read_dot_ig_agent(p_contact text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  saved public.prephub_dot_ig_agent_thread;
  prior public.prephub_dot_ig_test_opener;
begin
  if p_contact is null or p_contact !~ '^[0-9]{1,30}$' then
    raise exception 'Invalid ManyChat contact' using errcode = '22023';
  end if;
  select * into saved from public.prephub_dot_ig_agent_thread where contact_id = p_contact;
  if found then return to_jsonb(saved) - 'sms_offer_lead' - 'sms_offer_phone'; end if;

  select * into prior from public.prephub_dot_ig_test_opener where contact_id = p_contact;
  return jsonb_build_object(
    'revision', 0, 'history', '[]'::jsonb,
    'fields', jsonb_strip_nulls(jsonb_build_object('state', prior.state)),
    'opener_sent', prior.opener_claimed_at is not null, 'handoff', false,
    'timer_started_at', prior.question_at, 'last_inbound_at', prior.last_inbound_at
  );
end;
$$;

create function public.prephub_commit_dot_ig_agent(
  p_contact text, p_revision bigint, p_event text, p_inbound_at timestamptz,
  p_inbound text, p_reply text, p_fields jsonb, p_opener boolean,
  p_handoff boolean, p_start_timer boolean, p_inbound_key text, p_request_sms boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  prior jsonb;
  target_lead uuid;
  target_phone text;
  sms_status text;
  reply_text text := p_reply;
  disclosure constant text := $dot_sms$Want me to text you updates? Reply YES for recurring automated PREPHUB texts from DPA Help Center at your saved number.

Optional · frequency varies · msg & data rates may apply · STOP to opt out · HELP for help.
Privacy: dpahelpcenter.com/privacy
Terms: dpahelpcenter.com/sms-terms/$dot_sms$;
  saved public.prephub_dot_ig_agent_thread;
  turn_at timestamptz := statement_timestamp();
  start_timer boolean;
  offer_sms boolean := false;
begin
  if p_contact is null or p_contact !~ '^[0-9]{1,30}$' or p_revision is null
     or p_event is null or p_event not in ('inbound','timeout')
     or jsonb_typeof(p_fields) is distinct from 'object'
     or p_opener is null or p_handoff is null or p_start_timer is null or p_request_sms is null
     or (p_inbound_key is not null and p_inbound_key !~ '^[A-Za-z0-9:_-]{1,200}$')
     or (p_event = 'inbound' and (p_inbound_at is null or p_inbound_at > turn_at or coalesce(p_inbound, '') = '')) then
    raise exception 'Invalid test conversation turn' using errcode = '22023';
  end if;

  prior := public.prephub_read_dot_ig_agent(p_contact);
  insert into public.prephub_dot_ig_agent_thread (
    contact_id, fields, opener_sent, timer_started_at, last_inbound_at
  ) values (
    p_contact, prior->'fields', (prior->>'opener_sent')::boolean,
    (prior->>'timer_started_at')::timestamptz, (prior->>'last_inbound_at')::timestamptz
  ) on conflict (contact_id) do nothing;
  select * into strict saved from public.prephub_dot_ig_agent_thread where contact_id = p_contact for update;

  if saved.revision <> p_revision then
    return jsonb_build_object('status', 'conflict');
  end if;
  if (p_opener and saved.opener_sent) or saved.handoff
     or (p_event = 'timeout' and (saved.opener_sent or saved.timer_started_at is null
           or saved.last_inbound_at is null or saved.last_inbound_at > saved.timer_started_at
           or turn_at < saved.timer_started_at + interval '2 hours'
           or turn_at >= saved.last_inbound_at + interval '24 hours')) then
    return jsonb_build_object('status', 'suppressed');
  end if;
  if p_event = 'inbound' and (p_inbound_at <= turn_at - interval '24 hours'
    or (saved.last_inbound_at is not null and p_inbound_at < saved.last_inbound_at)) then
    return jsonb_build_object('status', 'suppressed');
  end if;
  if p_event='inbound' and p_inbound_key is not null then
    insert into private.prephub_dot_inbound_events(contact_id,event_key) values(p_contact,p_inbound_key)
      on conflict do nothing;
    if not found then return jsonb_build_object('status','duplicate'); end if;
  end if;

  if p_event='inbound' and p_inbound_key is not null and saved.sms_offered_at is not null
      and p_inbound_at > saved.sms_offered_at
      and p_inbound_at < saved.sms_offered_at + interval '24 hours'
      and upper(btrim(p_inbound)) = 'YES' then
    -- Recheck the active record and number at acceptance time.
    select t.lead_id,t.phone into target_lead,target_phone from private.prephub_dot_sms_target(p_contact) t;
    if target_lead = saved.sms_offer_lead and target_phone = saved.sms_offer_phone then
      perform public.prephub_sms_record_manychat(
        (select l.lead_id from public.prephub_leads l where l.id=target_lead),
        target_phone,p_contact,'2026-12-03-ig-sms',p_inbound_at
      );
      update private.prephub_sms_instagram_consent c set disclosure_text=disclosure
      where c.lead_id=target_lead and c.phone=target_phone and c.contact_id=p_contact
        and c.recorded_at=p_inbound_at and c.disclosure_version='2026-12-03-ig-sms';
      if found then
        sms_status := 'recorded';
        reply_text := 'Thanks, your PREPHUB text opt-in is recorded.';
      end if;
    end if;
    if sms_status is null then
      sms_status := 'not_recorded';
      reply_text := 'I couldn’t verify your number for text updates. Please check the phone number in your PREPHUB account.';
    end if;
  elsif p_event='inbound' and p_inbound_key is not null and p_request_sms and not p_opener and not p_handoff
      and public.prephub_dot_sms_context(p_contact)='available' then
    select t.lead_id,t.phone into target_lead,target_phone from private.prephub_dot_sms_target(p_contact) t;
    if target_lead is not null then
      offer_sms := true;
      sms_status := 'offered';
      reply_text := disclosure;
    end if;
  end if;

  start_timer := p_event = 'inbound' and p_start_timer and not saved.opener_sent
    and not p_opener and not p_handoff and sms_status is null and saved.timer_started_at is null;

  update public.prephub_dot_ig_agent_thread
    set revision = revision + 1,
        fields = fields || p_fields,
        history = history
          || case when p_event = 'inbound' then jsonb_build_array(jsonb_build_object('role','user','content',p_inbound)) else '[]'::jsonb end
          || case when coalesce(reply_text,'') <> '' then jsonb_build_array(jsonb_build_object('role','assistant','content',reply_text)) else '[]'::jsonb end,
        opener_sent = opener_sent or p_opener,
        handoff = handoff or p_handoff,
        timer_started_at = case when p_event = 'timeout' then null when start_timer then p_inbound_at else timer_started_at end,
        sms_offered_at = case when offer_sms then turn_at when p_event='inbound' then null else sms_offered_at end,
        sms_offer_lead = case when offer_sms then target_lead when p_event='inbound' then null else sms_offer_lead end,
        sms_offer_phone = case when offer_sms then target_phone when p_event='inbound' then null else sms_offer_phone end,
        last_inbound_at = case when p_event = 'inbound' then p_inbound_at else last_inbound_at end
  where contact_id = p_contact;

  return jsonb_build_object('status','committed','start_timer',start_timer,'sms_status',sms_status,'reply',reply_text);
end;
$$;

revoke all on function public.prephub_read_dot_ig_agent(text) from public, anon, authenticated;
revoke all on function public.prephub_commit_dot_ig_agent(text,bigint,text,timestamptz,text,text,jsonb,boolean,boolean,boolean,text,boolean) from public, anon, authenticated;
grant execute on function public.prephub_read_dot_ig_agent(text) to service_role;
grant execute on function public.prephub_commit_dot_ig_agent(text,bigint,text,timestamptz,text,text,jsonb,boolean,boolean,boolean,text,boolean) to service_role;
