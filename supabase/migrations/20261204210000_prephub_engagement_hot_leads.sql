create function private.prephub_hot_lead_content(p_lead uuid,p_signal text,p_opening text)
returns text language sql stable set search_path='' as $$
  select left(coalesce(nullif(btrim(concat_ws(' ',l.first_name,l.last_name)),''),'PREPHUB lead'),55)||' '||
    coalesce(private.prephub_e164(l.phone),'phone unavailable')||' · '||coalesce(l.nurture_state,'state unknown')||
    ' · '||l.current_readiness_score||'% · '||p_signal||' Opener: '||p_opening
  from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
  where l.id=p_lead and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
    and l.lead_id !~* '(^test|[-_]test[-_])'
    and lower(l.first_name)<>all(array['test','qa'])
    and private.prephub_e164(l.phone) is distinct from '+16892828783'
    and private.prephub_e164(l.phone) is distinct from '+13055189384';
$$;
revoke all on function private.prephub_hot_lead_content(uuid,text,text) from public,anon,authenticated;

create or replace function private.prephub_audit_alert(p_key text,p_lead uuid,p_purpose text,p_subject text,p_content text)
returns void language plpgsql set search_path='' as $$
declare message text:=p_content;
begin
  if p_lead is not null and p_purpose in ('ready','handoff','reply','submitted') then
    message:=private.prephub_hot_lead_content(p_lead,
      case p_purpose when 'ready' then 'Reached 100% readiness.' when 'handoff' then 'Asked for Doug.'
        when 'reply' then 'Replied to PREPHUB.' else 'Submitted a DPA application.' end,
      case p_purpose when 'ready' then 'I saw you reached 100%. Ready to go over your next step?'
        when 'handoff' then 'This is Doug. I saw you asked to speak with me.'
        when 'reply' then 'This is Doug. I saw your message. How can I help?'
        else 'I saw your application come in. What questions can I answer?' end);
    if message is null then return; end if;
  end if;
  insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
  select p_key,p_lead,c,p_purpose,p_subject,message from unnest(array['email','sms']) as c
  on conflict(event_key,channel) do nothing;
end;
$$;

create function private.prephub_engagement_video_signal()
returns trigger language plpgsql security definer set search_path='' as $$
declare duration integer; message text;
begin
  if new.lead_id is null or new.kind<>'on_demand' then return new; end if;
  select coalesce(duration_seconds,duration_minutes*60) into duration from public.webinars where id=new.webinar_id;
  if duration is null or duration<1 or new.watched_seconds*4<duration*3 then return new; end if;
  if tg_op='UPDATE' and old.watched_seconds*4>=duration*3 then return new; end if;
  message:=private.prephub_hot_lead_content(new.lead_id,'Watched at least 75% of the webinar.',
    'I saw you checked out the webinar. What’s your biggest question?');
  if message is not null then
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
    values('webinar-75:'||new.lead_id||':'||new.webinar_id,new.lead_id,'sms','ready','PREPHUB webinar engagement',message)
    on conflict(event_key,channel) do nothing;
  end if;
  return new;
end;
$$;
create trigger prephub_engagement_video_signal after insert or update of watched_seconds on public.webinar_watch_sessions
for each row execute function private.prephub_engagement_video_signal();

create table private.prephub_application_referrals (
  token uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  issued_at timestamptz not null default now(),
  clicked_at timestamptz,
  unique(lead_id)
);
alter table private.prephub_application_referrals enable row level security;

create function public.prephub_issue_application_ref(p_lead uuid)
returns uuid language sql security definer set search_path='' as $$
  insert into private.prephub_application_referrals(lead_id) values(p_lead)
  on conflict(lead_id) do update set issued_at=now()
  returning token;
$$;

create function public.prephub_visit_application_ref(p_token uuid)
returns void language plpgsql security definer set search_path='' as $$
declare referral private.prephub_application_referrals%rowtype; message text;
begin
  update private.prephub_application_referrals set clicked_at=now() where token=p_token
    and issued_at>=now()-interval '90 days' and clicked_at is null returning * into referral;
  if not found then return; end if;
  message:=private.prephub_hot_lead_content(referral.lead_id,'Opened the application from an email.',
    'I saw you opened the application. Want help getting started?');
  if message is not null then
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
    values('application-click:'||referral.lead_id,referral.lead_id,'sms','ready','PREPHUB application visit',message)
    on conflict(event_key,channel) do nothing;
  end if;
end;
$$;

create function private.prephub_engagement_reply_text()
returns trigger language plpgsql security definer set search_path='' as $$
declare message text;
begin
  if new.kind='owner_forward' and new.lead_id is not null and not new.is_test then
    message:=private.prephub_hot_lead_content(new.lead_id,'Replied to a PREPHUB text.',
      'I saw your message. How can I help?');
    if message is not null then new.context:=new.context||jsonb_build_object('hot_lead_summary',message); end if;
  end if;
  return new;
end;
$$;
create trigger prephub_engagement_reply_text before insert on private.prephub_sms_queue
for each row execute function private.prephub_engagement_reply_text();

revoke all on function public.prephub_issue_application_ref(uuid),public.prephub_visit_application_ref(uuid) from public,anon,authenticated;
grant execute on function public.prephub_issue_application_ref(uuid),public.prephub_visit_application_ref(uuid) to service_role;
