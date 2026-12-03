-- Review state is deliberately independent from Daisy and email release.
update private.prephub_sms_release set activated_at=null where singleton;

alter table private.prephub_sms_queue add column if not exists context jsonb not null default '{}';
alter table private.prephub_sms_queue drop constraint if exists prephub_sms_queue_kind_check;
alter table private.prephub_sms_queue add constraint prephub_sms_queue_kind_check
  check (kind in ('welcome','step','live','missed','login_2','login_4','login_7','login_14','step_7','step_14','step_30',
    'ready','dpa_start','dpa_resume','callback','transfer','live_registered','live_day','live_hour','live_start','live_replay','manual','owner_forward'));

create table if not exists private.prephub_sms_threads (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  pending_since timestamptz,
  last_inbound_at timestamptz not null
);
create table if not exists private.prephub_sms_instagram_consent (
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  phone text not null,
  contact_id text not null,
  disclosure_version text not null,
  recorded_at timestamptz not null,
  primary key (lead_id,phone)
);

create or replace function public.prephub_sms_record_manychat(p_lead text,p_phone text,p_contact text,p_version text,p_event_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare matched uuid;
begin
  if p_version<>'2026-12-03-ig-sms' or p_event_at>now()+interval '5 minutes' or p_event_at<now()-interval '1 day' then
    raise exception 'Fresh ManyChat SMS consent required';
  end if;
  select id into matched from public.prephub_leads where lead_id=p_lead and private.prephub_e164(phone)=private.prephub_e164(p_phone)
    and assessment #>> '{manychat,manychat_contact_id}'=p_contact and coalesce(assessment #>> '{manychat,is_test}','false')<>'true';
  if matched is null then raise exception 'ManyChat consent record did not match'; end if;
  insert into private.prephub_sms_instagram_consent values(matched,private.prephub_e164(p_phone),p_contact,p_version,p_event_at)
  on conflict(lead_id,phone) do update set recorded_at=greatest(excluded.recorded_at,prephub_sms_instagram_consent.recorded_at);
end;
$$;

create or replace function private.prephub_sms_can_send(p_lead uuid,p_phone text)
returns boolean language sql stable set search_path to '' as $$
  select not exists(select 1 from private.prephub_sms_suppression where phone=p_phone and stopped)
    and not exists(select 1 from public.prephub_phone_suppressions where phone=p_phone)
    and not exists(select 1 from public.prephub_leads n join public.prephub_contact_preferences p on p.lead_id=n.id where private.prephub_e164(n.phone)=p_phone and p.call_paused)
    and exists(select 1 from public.prephub_autopilot_snapshot l where l.id=p_lead and private.prephub_e164(l.phone)=p_phone
      and l.archived_at is null and l.deleted_at is null and l.purging_at is null
      and coalesce(l.assessment #>> '{manychat,is_test}','false')<>'true'
      and ((public.prephub_outreach_access(p_phone,'sms') and l.assessment #> '{sms_consent,opted_in}'='true'::jsonb
        and private.prephub_e164(l.assessment #>> '{sms_consent,phone}')=p_phone
        and l.assessment #>> '{sms_consent,disclosure_version}'='2026-12-01'
        and l.assessment #>> '{sms_consent,capture_method}'='optional_web_checkbox'
        and l.assessment #>> '{sms_consent,received_at}' is not null)
        or exists(select 1 from private.prephub_sms_instagram_consent i where i.lead_id=l.id and i.phone=p_phone
          and not exists(select 1 from public.prephub_leads n where private.prephub_e164(n.phone)=p_phone
            and n.assessment #> '{sms_consent,opted_in}'='false'::jsonb
            and n.assessment #>> '{sms_consent,received_at}'>to_char(i.recorded_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))));
$$;

create or replace function private.sms_transactional(kind text) returns boolean language sql immutable
set search_path='' as $$ select kind like 'live_%' or kind in ('callback','transfer','manual','owner_forward'); $$;

create or replace function public.prephub_sms_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare released timestamptz; jobs jsonb;
begin
  select activated_at into released from private.prephub_sms_release where singleton;
  if released is null or not pg_try_advisory_xact_lock(59209021) then return '[]'::jsonb; end if;
  update private.prephub_sms_queue set status='canceled',detail='Expired before delivery' where status='queued' and expires_at<=now();
  with permitted as (
    select l.*,private.prephub_e164(l.phone) sms_phone
    from public.prephub_autopilot_snapshot l
    where private.prephub_e164(l.phone)<>'+16892828783'
      and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
  ), candidates as (
    select l.id,l.sms_phone,'nurture:welcome:'||l.id as event_key,'welcome' as kind,l.created_at as due_at,
      l.created_at+interval '1 day' as expires_at,null::uuid as registration_id,'{}'::jsonb as context
    from permitted l where l.created_at>=released and l.created_at>now()-interval '1 day' and l.nurture_track='prephub'
    union all
    select l.id,l.sms_phone,'nurture:missed:'||c.id,'missed',c.updated_at+interval '10 minutes',c.updated_at+interval '1 day',null::uuid,'{}'
    from permitted l join public.daisy_crm_actions c on c.lead_id=l.id
    where c.kind='call' and (c.result->>'call_status'='no-answer' or c.result->>'outcome'='voicemail')
      and c.updated_at>=greatest(released,now()-interval '1 day') and l.nurture_track='prephub'
    union all
    select l.id,l.sms_phone,'nurture:login:'||l.id||':'||d,'login_'||d,l.created_at+make_interval(days=>d),
      l.created_at+make_interval(days=>d+1),null::uuid,'{}'
    from permitted l cross join unnest(array[2,4,7,14]) d
    where l.nurture_track='prephub' and l.claimed_at is null and l.last_seen_at is null
      and l.created_at+make_interval(days=>d) between greatest(released,now()-interval '1 day') and now()
    union all
    select l.id,l.sms_phone,'nurture:step:'||l.id||':'||l.next_section||':'||extract(epoch from milestone)::bigint||':'||d,
      'step_'||d,milestone+make_interval(days=>d),milestone+make_interval(days=>d+3),null::uuid,
      jsonb_build_object('section',l.next_section,'milestone',milestone)
    from permitted l cross join unnest(array[7,14,30]) d
      cross join lateral (select greatest(l.claimed_at,l.section_completed_at) milestone) m
    where l.nurture_track='prephub' and (l.claimed_at is not null or l.last_seen_at is not null) and l.next_section is not null
      and milestone+make_interval(days=>d) between greatest(released,now()-interval '3 days') and now()
    union all
    select l.id,l.sms_phone,'nurture:'||kind||':'||l.id,kind,l.dpa_entered_at,
      l.dpa_entered_at+interval '3 days',null::uuid,'{}'
    from permitted l cross join unnest(array['ready','dpa_start']) kind
    where l.nurture_track='dpa' and l.dpa_entered_at>=greatest(released,now()-interval '3 days')
      and (kind='dpa_start' or l.dpa_entered_at>l.created_at+interval '5 minutes')
    union all
    select l.id,l.sms_phone,'nurture:dpa_resume:'||l.id,'dpa_resume',a.created+interval '3 days',
      a.created+interval '6 days',null::uuid,'{}'
    from permitted l join public.prephub_applications draft on draft.lead_id=l.id and draft.submitted_at is null
    cross join lateral(select min(occurred_at) created from public.prephub_application_audit where lead_id=l.id and event='created') a
    where l.nurture_track='dpa' and a.created+interval '3 days' between greatest(released,now()-interval '3 days') and now()
    union all
    select l.id,l.sms_phone,'nurture:'||kind||':'||r.id,kind,due,r.session_at+expiry,r.id,
      jsonb_build_object('session_at',r.session_at,'live_link','https://www.dpahelpcenter.com/webinar/live/?id='||r.webinar_id||'#invite='||room.invite_key,
        'replay_link',r.tracking->>'replay_url')
    from permitted l join public.webinar_registrations r on r.lead_id=l.id
    join public.webinar_live_rooms room on room.webinar_id=r.webinar_id
    join public.webinars webinar on webinar.id=r.webinar_id
    cross join lateral(values
      ('live_registered',r.created_at,interval '0'),
      ('live_day',r.session_at-interval '1 day',interval '-1 hour'),
      ('live_hour',r.session_at-interval '1 hour',interval '0'),
      ('live_start',r.session_at,interval '15 minutes'),
      ('live_replay',r.session_at+interval '1 day',interval '2 days')) t(kind,due,expiry)
    where r.source='prephub-live' and r.session_at >= timestamptz '2026-12-29 19:00:00-05'
      and extract(isodow from r.session_at at time zone 'America/New_York')=2
      and date_trunc('month',r.session_at at time zone 'America/New_York')<>date_trunc('month',(r.session_at at time zone 'America/New_York')+interval '7 days')
      and (r.session_at at time zone 'America/New_York')::time=time '19:00'
      and due>=released and due<=now() and now()<r.session_at+expiry
      and r.tracking #> '{webinar_sms_opt_in}'='true'::jsonb and private.prephub_e164(r.phone)=l.sms_phone
      and (kind<>'live_replay' or r.attended_at is null and r.tracking->>'replay_url' like 'https://www.dpahelpcenter.com/webinar/%')
    union all
    select l.id,l.sms_phone,'nurture:callback:'||j.id,'callback',j.created_at,j.due_at,null::uuid,
      jsonb_build_object('day_time',to_char(j.due_at at time zone 'America/New_York','FMDay, FMMonth FMDD at FMHH12:MI AM')||' ET','callback_id',j.id)
    from permitted l join public.prephub_followup_jobs j on j.lead_id=l.id
    where j.task_kind='callback' and j.status='pending' and j.created_at>=released and j.due_at>now()
      and j.evidence->>'outbound_caller_id'='+16892681400'
    union all
    select l.id,l.sms_phone,'nurture:transfer:'||j.id,'transfer',j.created_at,j.due_at,null::uuid,jsonb_build_object('callback_id',j.id)
    from permitted l join public.prephub_followup_jobs j on j.lead_id=l.id 
    where j.task_kind='callback' and j.task_owner='Doug' and j.status='pending' and j.created_at>=released and j.due_at>now()
      and j.evidence->>'source'='failed_doug_transfer'
      and (j.due_at at time zone 'America/New_York')::date=(now() at time zone 'America/New_York')::date
  )
  insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,registration_id,context)
  select * from candidates on conflict(event_key) do nothing;

  with due as (
    select distinct on (q.phone) q.id,q.due_at from private.prephub_sms_queue q
    where q.status='queued' and not q.is_test and q.due_at<=now() and q.expires_at>now()
      and (private.sms_transactional(q.kind) or not exists(select 1 from private.prephub_sms_threads t where t.lead_id=q.lead_id and t.pending_since is not null))
      and not exists(select 1 from private.prephub_sms_queue recent where recent.phone=q.phone and not recent.is_test
        and recent.status in ('working','sent','uncertain') and recent.attempted_at>now()-interval '20 hours'
        and not private.sms_transactional(q.kind) and not private.sms_transactional(recent.kind)
        and not(q.kind='dpa_start' and recent.kind='ready'))
    order by q.phone,case when q.kind='ready' then 0 when q.kind='welcome' then 1 else 2 end,q.due_at,q.id
  ), claimed as (
    update private.prephub_sms_queue q set status='working',attempted_at=now()
    where q.id in (select id from due order by due_at,id limit 5) returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'phone',q.phone,'kind',q.kind,'first_name',l.first_name,'score',l.current_readiness_score,
    'zip',l.zip,'state',l.nurture_state,'timezone',l.assessment->>'timezone','context',q.context)),'[]'::jsonb) into jobs
  from claimed q join public.prephub_autopilot_snapshot l on l.id=q.lead_id;
  return jobs;
end;
$$;

create or replace function public.prephub_sms_eligible(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.prephub_sms_queue q join public.prephub_autopilot_snapshot l on l.id=q.lead_id
    where q.id=p_id and q.status='working' and q.expires_at>now() and not q.is_test
      and exists(select 1 from private.prephub_sms_release where activated_at is not null)
      and (q.kind='owner_forward' and
          q.phone='+16892828783' and not exists(select 1 from private.prephub_sms_suppression where phone=q.phone and stopped)
        or q.kind<>'owner_forward' and private.prephub_sms_can_send(q.lead_id,q.phone))
      and (private.sms_transactional(q.kind) or not exists(select 1 from private.prephub_sms_threads t where t.lead_id=q.lead_id and t.pending_since is not null))
      and ((q.kind in ('welcome','missed','step') or q.kind like 'login_%' or q.kind like 'step_%') and l.nurture_track='prephub'
        or q.kind in ('ready','dpa_start','dpa_resume') and l.nurture_track='dpa' or private.sms_transactional(q.kind))
      and (q.kind not like 'login_%' or l.claimed_at is null and l.last_seen_at is null)
      and (q.kind not like 'step_%' or l.next_section=q.context->>'section'
        and greatest(l.claimed_at,l.section_completed_at)=(q.context->>'milestone')::timestamptz)
      and (q.kind<>'dpa_resume' or exists(select 1 from public.prephub_applications a where a.lead_id=q.lead_id and a.submitted_at is null))
      and (q.kind<>'dpa_start' or not exists(select 1 from public.prephub_applications a where a.lead_id=q.lead_id))
      and (q.kind not like 'live_%' or exists(select 1 from public.webinar_registrations r where r.id=q.registration_id
        and r.lead_id=q.lead_id and r.source='prephub-live' and private.prephub_e164(r.phone)=q.phone
        and r.tracking #> '{webinar_sms_opt_in}'='true'::jsonb and (q.kind<>'live_replay' or r.attended_at is null)))
      and (q.kind not in ('callback','transfer') or exists(select 1 from public.prephub_followup_jobs j
        where j.id=(q.context->>'callback_id')::uuid and j.lead_id=q.lead_id and j.status='pending' and j.due_at>now())));
$$;

create or replace function private.record_prephub_sms_thread() returns trigger
language plpgsql security definer set search_path='' as $$
declare inbound_kind text:=new.metadata->>'keyword'; caller record; want_doug boolean; due timestamptz;
begin
  if new.channel<>'sms' or new.provider<>'twilio' or new.direction<>'inbound' or new.template_key<>'prephub_sms_reply'
    or new.metadata->>'test'='true' then return new; end if;
  update public.lead_communications c set metadata=c.metadata||jsonb_build_object('replied_to_template',(
    select sent.template_key from public.lead_communications sent
    where sent.lead_id=new.lead_id and sent.provider='twilio' and sent.channel='sms' and sent.direction='outbound'
      and sent.template_key like 'prephub_sms_%' and sent.template_key<>'prephub_sms_owner_forward' and sent.status in ('sent','delivered')
    order by sent.occurred_at desc,sent.id desc limit 1
  )) where c.id=new.id;
  if inbound_kind is distinct from 'MESSAGE' then return new; end if;

  insert into private.prephub_sms_threads values(new.lead_id,now(),now())
  on conflict(lead_id) do update set pending_since=coalesce(prephub_sms_threads.pending_since,excluded.pending_since),last_inbound_at=excluded.last_inbound_at;
  select first_name,last_name,phone into caller from public.prephub_leads where id=new.lead_id;
  insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,context)
  values(new.lead_id,'+16892828783','owner-forward:'||new.id,'owner_forward',now(),now()+interval '2 days',
    jsonb_build_object('name',concat_ws(' ',caller.first_name,caller.last_name),'body',left(new.summary,270),
      'link','https://www.dpahelpcenter.com/manager/#sms-thread='||new.lead_id))
  on conflict(event_key) do nothing;

  if new.summary ~* '\m(please call|call me|call back|ring me|speak to doug|talk to doug|can doug call)\M'
     and new.summary !~* 'don.t call|do not call|not call|stop call' then
    want_doug:=new.summary ~* '\mdoug\M';
    due:=now();
    -- The existing callback dispatcher applies the actual business-hour and calling gates.
    insert into public.prephub_followup_jobs(lead_id,step_key,channel,task_kind,task_owner,task_title,due_at,status,reason,evidence)
    values(new.lead_id,'sms-callback:'||new.id,'call','callback',case when want_doug then 'Doug' else 'Daisy' end,
      'Reply to requested text callback',due,
      case when want_doug or not public.prephub_outreach_access(caller.phone,'call') then 'needs_review' else 'pending' end,
      'Callback requested by SMS',
      jsonb_build_object('source','sms_callback','inbound_id',new.id,'request_quote',left(new.summary,500)))
    on conflict(lead_id,step_key) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists prephub_sms_thread_received on public.lead_communications;
create trigger prephub_sms_thread_received after insert on public.lead_communications for each row execute function private.record_prephub_sms_thread();

create or replace function public.prephub_sms_manager_summary() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('enabled',exists(select 1 from private.prephub_sms_release where activated_at is not null),
    'steps',coalesce((select jsonb_object_agg(step,jsonb_build_object('sent',sent,'replied',replied,'opted_out',opted_out))
    from (select replace(case when direction='outbound' then template_key else metadata->>'replied_to_template' end,'prephub_sms_','') step,
      count(*) filter(where direction='outbound' and status in ('sent','delivered')) sent,
      count(*) filter(where direction='inbound' and metadata->>'keyword'='MESSAGE') replied,
      count(*) filter(where direction='inbound' and metadata->>'keyword'='STOP') opted_out
      from public.lead_communications where provider='twilio' and channel='sms' and coalesce(metadata->>'test','false')<>'true'
      and (direction='outbound' and template_key like 'prephub_sms_%' or direction='inbound' and metadata ? 'replied_to_template' and metadata->>'replied_to_template' is not null)
      group by 1) records),'{}'::jsonb))
  where private.is_manager();
$$;

create or replace function public.prephub_sms_manager_funnel(p_leads uuid[])
returns table(lead_id uuid,texts_sent bigint,texts_delivered bigint,texts_replied bigint,texts_opted_out bigint)
language sql stable security definer set search_path='' as $$
 select c.lead_id,count(*) filter(where c.direction='outbound' and c.status in ('sent','delivered')),
   count(*) filter(where c.direction='outbound' and c.status='delivered'),
   count(*) filter(where c.direction='inbound' and c.metadata->>'keyword'='MESSAGE'),
   count(*) filter(where c.direction='inbound' and c.metadata->>'keyword'='STOP')
 from public.lead_communications c where private.is_manager() and c.lead_id=any(p_leads)
   and c.channel='sms' and c.template_key<>'prephub_sms_owner_forward' and coalesce(c.metadata->>'test','false')<>'true'
 group by c.lead_id;
$$;

create or replace function public.prephub_sms_manager_inbox(p_lead uuid default null)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',exists(select 1 from private.prephub_sms_release where activated_at is not null),
   'threads',coalesce((select jsonb_agg(to_jsonb(t) order by t.last_inbound_at desc)
     from (select l.id lead_id,concat_ws(' ',l.first_name,l.last_name) name,h.pending_since is not null unread,h.last_inbound_at
      from private.prephub_sms_threads h join public.prephub_leads l on l.id=h.lead_id
      left join public.lead_operations o on o.lead_id=l.id where o.archived_at is null and o.deleted_at is null
      order by h.last_inbound_at desc limit 100) t),'[]'::jsonb),
   'messages',coalesce((select jsonb_agg(to_jsonb(m) order by m.at)
      from (select occurred_at at,direction,status,summary body,subject from public.lead_communications c
        join public.prephub_leads l on l.id=c.lead_id
        left join public.lead_operations o on o.lead_id=l.id
        where c.lead_id=p_lead and c.channel='sms' and c.template_key<>'prephub_sms_owner_forward'
          and o.archived_at is null and o.deleted_at is null order by occurred_at desc limit 60) m),'[]'::jsonb))
 where private.is_manager();
$$;

create or replace function public.prephub_sms_manager_reply(p_lead uuid,p_body text,p_request uuid)
returns void language plpgsql security definer set search_path='' as $$
declare recipient text;
begin
 if not private.is_manager() then raise exception 'Manager access required'; end if;
 if not exists(select 1 from private.prephub_sms_release where activated_at is not null) then raise exception 'Texting is paused for review'; end if;
 if char_length(btrim(coalesce(p_body,''))) not between 1 and 350 then raise exception 'Enter a reply up to 350 characters'; end if;
 if not exists(select 1 from private.prephub_sms_threads where lead_id=p_lead) then raise exception 'Choose an inbound conversation'; end if;
 select private.prephub_e164(phone) into recipient from public.prephub_leads where id=p_lead;
 if not private.prephub_sms_can_send(p_lead,recipient) then raise exception 'Recipient does not have current SMS permission'; end if;
 insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,context)
 values(p_lead,recipient,'manager-reply:'||p_request,'manual',now(),now()+interval '7 days',jsonb_build_object('body',btrim(p_body),'actor',auth.uid()))
 on conflict(event_key) do nothing;
end;
$$;

create or replace function public.prephub_sms_manager_handled(p_lead uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not private.is_manager() then raise exception 'Manager access required'; end if;
 update private.prephub_sms_threads set pending_since=null where lead_id=p_lead;
end;
$$;

revoke all on function public.prephub_sms_record_manychat(text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.prephub_sms_record_manychat(text,text,text,text,timestamptz) to service_role;
revoke all on function public.prephub_sms_manager_summary(),public.prephub_sms_manager_funnel(uuid[]),public.prephub_sms_manager_inbox(uuid),
 public.prephub_sms_manager_reply(uuid,text,uuid),public.prephub_sms_manager_handled(uuid) from public,anon;
grant execute on function public.prephub_sms_manager_summary(),public.prephub_sms_manager_funnel(uuid[]),public.prephub_sms_manager_inbox(uuid),
 public.prephub_sms_manager_reply(uuid,text,uuid),public.prephub_sms_manager_handled(uuid) to authenticated;
