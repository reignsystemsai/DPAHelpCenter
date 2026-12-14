alter table private.instagram_dm_backbone_state
  add column summary jsonb,
  add column summary_at timestamptz;

create table private.instagram_dm_backbone_sweep_actions (
  night date not null,
  contact_id text not null,
  inbound_id uuid not null references public.ig_dm_messages(id) on delete cascade,
  kind text not null check (kind in ('answer','nudge')),
  status text not null default 'claimed' check (status in ('claimed','sent','uncertain','skipped')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (night,contact_id),
  check (contact_id ~ '^[0-9]{1,30}$')
);

-- A durable claim blocks a duplicate on retries even when the provider outcome
-- is unknown, and traverses only the imported PREPHUB conversation history.
create function public.instagram_dm_backbone_sweep_claim(
  p_night date, p_contact text, p_inbound uuid, p_kind text
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  row_state private.instagram_dm_backbone_state;
  lead_thread public.ig_dm_conversations;
  last_inbound public.ig_dm_messages;
  local_clock timestamp := clock_timestamp() at time zone 'America/New_York';
  last_outbound timestamptz;
begin
  if local_clock::date <> p_night or local_clock::time < time '23:00'
    or p_kind not in ('answer','nudge') then return false; end if;
  select * into row_state from private.instagram_dm_backbone_state
  where contact_id=p_contact and not pilot for update;
  if not found or coalesce(row_state.fields->>'stage','') not in (
    'greeting_reply','state','interest','readiness','email','manual_score','area','timeline','wrap'
  ) then return false; end if;
  select * into lead_thread from public.ig_dm_conversations
  where contact_id=p_contact and not is_test for update;
  if not found or lead_thread.handoff or coalesce(lead_thread.conversation_stage,'') in (
    'assigned','handoff','paused','closed','finished','outside','declined'
  ) then return false; end if;
  select * into last_inbound from public.ig_dm_messages
  where conversation_id=lead_thread.id and direction='inbound' order by occurred_at desc,id desc limit 1;
  if not found or last_inbound.id <> p_inbound or last_inbound.occurred_at > clock_timestamp()
    or last_inbound.occurred_at <= clock_timestamp()-interval '24 hours' then return false; end if;
  select max(occurred_at) into last_outbound from public.ig_dm_messages
  where conversation_id=lead_thread.id and direction='outbound';
  if p_kind='answer' and coalesce(last_outbound >= last_inbound.occurred_at,false) then return false; end if;
  if p_kind='nudge' and (row_state.fields->>'stage'='wrap' or last_outbound is null
    or last_outbound < last_inbound.occurred_at
    or last_outbound > clock_timestamp()-interval '1 hour'
    or (select count(*) from private.instagram_dm_backbone_sweep_actions
      where contact_id=p_contact and kind='nudge' and status<>'skipped' and created_at>=last_inbound.occurred_at) >= 2
  ) then return false; end if;

  insert into private.instagram_dm_backbone_sweep_actions(night,contact_id,inbound_id,kind)
  values(p_night,p_contact,p_inbound,p_kind) on conflict do nothing;
  return found;
end
$$;

create function public.instagram_dm_backbone_sweep_finish(
  p_night date, p_contact text, p_status text
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_status not in ('sent','uncertain','skipped') then return false; end if;
  update private.instagram_dm_backbone_sweep_actions
  set status=p_status, sent_at=case when p_status='sent' then clock_timestamp() end
  where night=p_night and contact_id=p_contact and status='claimed';
  return found;
end
$$;

create function public.instagram_dm_backbone_summary(
  p_contact text, p_pilot boolean, p_inbound uuid, p_summary jsonb
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  thread_id uuid;
  latest_id uuid;
begin
  if jsonb_typeof(p_summary) is distinct from 'object' or length(p_summary::text)>2400
    or p_summary - array['state','score','areas','plan','timeline','last_step','open_question'] <> '{}'::jsonb
    then raise exception 'Invalid Instagram DM summary'; end if;
  select id into thread_id from public.ig_dm_conversations where contact_id=p_contact and is_test=p_pilot;
  if not found then return false; end if;
  select id into latest_id from public.ig_dm_messages
  where conversation_id=thread_id and direction='inbound' order by occurred_at desc,id desc limit 1;
  if latest_id is distinct from p_inbound then return false; end if;
  update private.instagram_dm_backbone_state
  set summary=p_summary, summary_at=clock_timestamp()
  where contact_id=p_contact and pilot=p_pilot;
  return found;
end
$$;

create function public.instagram_dm_backbone_sweep_recap(p_night date)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
  select 'instagram-nightly:'||p_night,'daily_status','Instagram DM',
    format('Nightly Instagram inbox: %s answered, %s nudged.',
      count(*) filter (where kind='answer' and status='sent'),
      count(*) filter (where kind='nudge' and status='sent')),
    'View Instagram conversations in PREPHUB.','logged'
  from private.instagram_dm_backbone_sweep_actions where night=p_night
  on conflict (event_key) do update set summary=excluded.summary
$$;

revoke all on function public.instagram_dm_backbone_sweep_claim(date,text,uuid,text),
  public.instagram_dm_backbone_sweep_finish(date,text,text),
  public.instagram_dm_backbone_summary(text,boolean,uuid,jsonb),
  public.instagram_dm_backbone_sweep_recap(date) from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_sweep_claim(date,text,uuid,text),
  public.instagram_dm_backbone_sweep_finish(date,text,text),
  public.instagram_dm_backbone_summary(text,boolean,uuid,jsonb),
  public.instagram_dm_backbone_sweep_recap(date) to service_role;

-- The caller has already validated an existing PREPHUB session with Auth.
-- A ManyChat-supplied address is never accepted as that session's identity.
create function public.instagram_dm_backbone_bind_account(
  p_contact text, p_pilot boolean, p_user uuid, p_email text, p_handle text
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  matched_lead uuid;
  matched_count integer;
begin
  if p_contact is null or p_contact !~ '^[0-9]{1,30}$' or p_user is null or p_pilot is null
    or p_email is null or p_email='' or p_handle is null or p_handle !~ '^[a-z0-9._]{1,30}$'
    then return false; end if;
  insert into public.ig_dm_conversations(contact_id,is_test) values(p_contact,p_pilot)
  on conflict (contact_id,is_test) do nothing;
  perform 1 from public.ig_dm_conversations where contact_id=p_contact and is_test=p_pilot for update;
  perform pg_advisory_xact_lock(24560, 1793);
  select (array_agg(l.id order by l.id))[1], count(*)
  into matched_lead, matched_count
  from public.prephub_leads l
  join public.lead_operations o on o.lead_id=l.id
  where lower(btrim(l.email))=p_email and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    and (l.lead_id like 'DPA-MC-TEST-%' or coalesce(l.assessment#>>'{manychat,is_test}'='true',false)
      or coalesce(l.assessment#>>'{test_cohort,is_test}'='true',false)
      or coalesce(l.assessment->>'owner_test'='true',false))=p_pilot;
  if matched_count<>1 or not exists (select 1 from public.prephub_leads where id=matched_lead and user_id=p_user)
    then return false; end if;
  if exists (
    select 1 from public.ig_dm_conversations where contact_id=p_contact and is_test=p_pilot
      and (match_status='needs_review' or (lead_id is not null and lead_id <> matched_lead))
  ) then return false; end if;

  insert into private.dot_prephub_links(contact_id,is_test,lead_id)
  values (p_contact,p_pilot,matched_lead)
  on conflict do nothing;
  if not exists (
    select 1 from private.dot_prephub_links where contact_id=p_contact and is_test=p_pilot and lead_id=matched_lead
  ) then return false; end if;

  insert into public.ig_dm_conversations as saved(contact_id,is_test,lead_id,ig_username,match_status)
  values (p_contact,p_pilot,matched_lead,p_handle,'linked')
  on conflict (contact_id,is_test) do update
  set lead_id=excluded.lead_id, ig_username=excluded.ig_username, match_status='linked'
  where saved.match_status<>'needs_review' and (saved.lead_id is null or saved.lead_id=matched_lead);
  return found;
end
$$;

revoke all on function public.instagram_dm_backbone_bind_account(text,boolean,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_bind_account(text,boolean,uuid,text,text)
  to service_role;

create function public.instagram_dm_backbone_context(p_contact text, p_pilot boolean)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'fields', coalesce(s.fields, jsonb_build_object('stage', c.conversation_stage)),
    'stopReason', c.conversation_stage,
    'assignedToDoug', c.handoff,
    'thread', coalesce((
      select jsonb_agg(jsonb_build_object('id',m.id,'event_id',m.event_id,'direction',m.direction,
        'occurred_at',m.occurred_at,'body',m.body) order by m.occurred_at,m.id)
      from public.ig_dm_messages m where m.conversation_id=c.id
    ), '[]'::jsonb)
  )
  from public.ig_dm_conversations c
  left join private.instagram_dm_backbone_state s on s.contact_id=c.contact_id and s.pilot=c.is_test
  where c.contact_id=p_contact and c.is_test=p_pilot
$$;

revoke all on function public.instagram_dm_backbone_context(text,boolean) from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_context(text,boolean) to service_role;

create function public.instagram_dm_backbone_sweep_page(p_after text, p_night date)
returns table(contact_id text, context jsonb, nudges jsonb)
language sql stable security definer set search_path = ''
as $$
  select c.contact_id, public.instagram_dm_backbone_context(c.contact_id,false),
    coalesce((
      select jsonb_agg(jsonb_build_object('night',a.night,'sent_at',coalesce(a.sent_at,a.created_at)))
      from private.instagram_dm_backbone_sweep_actions a
      where a.contact_id=c.contact_id and a.kind='nudge' and a.status<>'skipped' and a.night between p_night-2 and p_night
    ),'[]'::jsonb)
  from public.ig_dm_conversations c
  where not c.is_test and c.contact_id>coalesce(p_after,'')
  order by c.contact_id limit 20
$$;

revoke all on function public.instagram_dm_backbone_sweep_page(text,date) from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_sweep_page(text,date) to service_role;

-- The optional Vault secret keeps the scheduler dormant during the pilot.
-- The Edge Function also requires live mode and independently checks 23:00 ET.
select cron.schedule('instagram-dm-backbone-nightly','0 3,4 * * *',$night$
  select net.http_post(
    url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/instagram-dm-backbone/nightly',
    headers := jsonb_build_object('X-Instagram-Sweep-Key',key.decrypted_secret,'Content-Type','application/json'),
    body := '{}'::jsonb, timeout_milliseconds := 120000
  )
  from vault.decrypted_secrets key
  where key.name='instagram_dm_backbone_sweep_key'
    and extract(hour from now() at time zone 'America/New_York')=23
  order by key.created_at desc limit 1
$night$);

-- A click and the one-hour fallback compete for the same locked stage.
create function public.instagram_dm_backbone_advance_live(
  p_contact text, p_pilot boolean, p_card_event text, p_click_event text
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  saved private.instagram_dm_backbone_state;
  thread public.ig_dm_conversations;
  last_input public.ig_dm_messages;
  last_output public.ig_dm_messages;
  next_stage text;
  now_at timestamptz := clock_timestamp();
begin
  select * into saved from private.instagram_dm_backbone_state
  where contact_id=p_contact and pilot=p_pilot for update;
  if not found or p_card_event is null or saved.fields->>'live_card_event' is distinct from p_card_event
    then return null; end if;
  next_stage := case saved.fields->>'stage'
    when 'first_live' then 'readiness' when 'timeline_live' then 'wrap' end;
  if next_stage is null then return null; end if;

  select * into thread from public.ig_dm_conversations
  where contact_id=p_contact and is_test=p_pilot for update;
  if not found or thread.handoff or coalesce(thread.conversation_stage,'') in ('paused','closed','handoff','finished')
    then return null; end if;
  select * into last_input from public.ig_dm_messages
  where conversation_id=thread.id and direction='inbound' order by occurred_at desc,id desc limit 1;
  if not found or last_input.occurred_at <= now_at - interval '24 hours' or last_input.occurred_at > now_at
    then return null; end if;
  select * into last_output from public.ig_dm_messages
  where conversation_id=thread.id and direction='outbound' order by occurred_at desc,id desc limit 1;
  if not found or last_output.event_id <> p_card_event then return null; end if;

  if p_click_event is null then
    if last_input.occurred_at >= last_output.occurred_at
      or last_output.occurred_at > now_at - interval '1 hour' then return null; end if;
  elsif last_input.event_id <> p_click_event or last_input.occurred_at <= last_output.occurred_at
    or lower(btrim(last_input.body)) <> 'save my spot' then return null; end if;

  update private.instagram_dm_backbone_state set fields=fields-'live_card_event'||jsonb_build_object('stage',next_stage)
  where contact_id=p_contact and pilot=p_pilot;
  return next_stage;
end
$$;

revoke all on function public.instagram_dm_backbone_advance_live(text,boolean,text,text) from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_advance_live(text,boolean,text,text) to service_role;

-- Private, short-lived signed delivery. Personalized cards never enter the
-- public program-card bucket.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('prephub-personal-readiness','prephub-personal-readiness',false,2000000,array['image/png'])
on conflict (id) do nothing;
