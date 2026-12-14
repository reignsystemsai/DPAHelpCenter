create table private.prephub_live_sequence (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  templates jsonb not null default '{}',
  replay_links jsonb not null default '{}'
);
insert into private.prephub_live_sequence default values;

create table private.prephub_live_deliveries (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null,
  event_date date not null,
  piece text not null,
  channel text not null check(channel in ('email','sms')),
  due_at timestamptz not null,
  status text not null default 'sending' check(status in ('sending','accepted','failed','uncertain','held')),
  provider_id text,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz,
  replay_at timestamptz,
  unique (lead_id,event_date,piece)
);
create index prephub_live_deliveries_by_date on private.prephub_live_deliveries (event_date,created_at desc);
create table private.prephub_live_joins (
  event_date date not null,
  lead_id uuid not null,
  session_id uuid not null,
  join_id uuid not null,
  joined_at timestamptz not null default now(),
  primary key(event_date, lead_id, join_id)
);

create function private.prephub_live_date(p_month date) returns date language sql immutable
set search_path='' as $$
  select last_day - ((extract(isodow from last_day)::integer + 5) % 7)
  from (select (date_trunc('month',p_month::timestamp)+interval '1 month - 1 day')::date as last_day) s
$$;

create function public.prephub_live_sequence_manager(p_change jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  settings private.prephub_live_sequence;
  today date := timezone('America/New_York',now())::date;
  next_date date;
  result jsonb;
  template_key text;
  edit jsonb;
  required_token text;
begin
  if not (current_setting('request.jwt.claim.role',true)='service_role' and p_change is null) is true
    and not exists(select 1 from public.manager_members where user_id=auth.uid() and active and role='owner') then
    raise exception 'Owner access required' using errcode='42501';
  end if;
  if p_change is not null then
    if p_change ? 'templates' and (jsonb_typeof(p_change->'templates') <> 'object' or length((p_change->'templates')::text)>30000) then
      raise exception 'Invalid templates';
    end if;
    if p_change ? 'templates' then
      for template_key,edit in select key,value from jsonb_each(p_change->'templates') loop
        required_token := case
          when template_key in ('invite28','invite21','invite14','invite7') then '{{register}}'
          when template_key in ('tomorrowEmail','tomorrowSms','todayEmail','hourSms','quarterSms') then '{{join}}'
          when template_key='replay' then '{{replay}}'
          when template_key='thanks' then '{{prephub}}'
          else null end;
        if required_token is null or coalesce(position(required_token in (edit->>'body')),0)=0 then
          raise exception 'Keep the required link in the % template',template_key;
        end if;
        if template_key not in ('tomorrowSms','hourSms','quarterSms') and coalesce(length(edit->>'subject'),0) not between 1 and 180 then
          raise exception 'Enter a subject for the % template',template_key;
        end if;
      end loop;
    end if;
    if p_change ? 'replay' and (coalesce(p_change->>'replay','') !~ '^https://[^[:space:]]+$' or (p_change->>'event')::date <> private.prephub_live_date((p_change->>'event')::date)) then
      raise exception 'Enter an HTTPS replay link and a Live date';
    end if;
    update private.prephub_live_sequence set
      enabled=coalesce((p_change->>'enabled')::boolean,enabled),
      templates=coalesce(p_change->'templates',templates),
      replay_links=case when p_change ? 'replay' then replay_links || jsonb_build_object(p_change->>'event',p_change->>'replay') else replay_links end;
  end if;
  select * into settings from private.prephub_live_sequence;
  select min(date) into next_date from (
    select private.prephub_live_date((today + make_interval(months => n))::date) as date from generate_series(0,12) n
  ) d where (date+time '19:00') at time zone 'America/New_York'>now();
  select jsonb_build_object('enabled', settings.enabled,'templates',settings.templates,'replays',settings.replay_links,'event',next_date,
    'dates',(select jsonb_agg(private.prephub_live_date((next_date+make_interval(months=>n))::date) order by n) from generate_series(0,11) n),
    'room',(select '/webinar/live/?id='||a.intro_webinar||'#invite='||r.invite_key from public.prephub_autopilot_settings a
      join public.webinar_live_rooms r on r.webinar_id=a.intro_webinar where a.id and a.intro_webinar is distinct from a.dpa_webinar),
    'events',(select coalesce(jsonb_agg(to_jsonb(s) order by event_date desc),'[]') from (
      select event_date, count(*) filter(where status='accepted' and piece like 'invite%') as invites,
        count(*) filter(where opened_at is not null) as opens, count(*) filter(where clicked_at is not null) as clicks,
        count(*) filter(where replay_at is not null) as replay_views,
        (select count(distinct r.lead_id) from public.webinar_registrations r join public.prephub_autopilot_settings a
          on a.id and a.intro_webinar=r.webinar_id where r.source='prephub-live'
          and timezone('America/New_York',r.session_at)::date=d.event_date) as registrations,
        (select count(distinct j.lead_id) from private.prephub_live_joins j where j.event_date=d.event_date) as attendees,
        (select count(*) from private.prephub_live_joins j where j.event_date=d.event_date) as joins,
        (select count(distinct j.lead_id) from private.prephub_live_joins j
          join public.webinar_registrations r on r.lead_id=j.lead_id and timezone('America/New_York',r.session_at)::date=j.event_date
          join public.prephub_autopilot_settings a on a.id and a.intro_webinar=r.webinar_id
          where j.event_date=d.event_date and r.source='prephub-live') as registered_attendees,
        (select count(distinct d2.lead_id) from private.prephub_live_deliveries d2
          where d2.event_date=d.event_date and d2.status='accepted' and exists (
            select from public.preparation_tasks t where t.lead_id=d2.lead_id and t.completed
              and t.completed_at between ((d2.event_date+time '19:00') at time zone 'America/New_York')
                and ((d2.event_date+7+time '19:00') at time zone 'America/New_York')
            union all
            select from public.prephub_workflow_events w cross join lateral
              jsonb_each(coalesce(w.data#>'{evidence,readiness,sections}','{}')) section
            where w.lead_id=d2.lead_id and w.event_type='saved_progress' and section.value='25'::jsonb
              and w.data#>array['evidence','readiness','assessed',section.key]='true'::jsonb
              and w.created_at between ((d2.event_date+time '19:00') at time zone 'America/New_York')
                and ((d2.event_date+7+time '19:00') at time zone 'America/New_York')
              and not exists(select from public.prephub_workflow_events older
                where older.lead_id=w.lead_id and older.event_type='saved_progress'
                  and older.created_at<((d2.event_date+time '19:00') at time zone 'America/New_York')
                  and older.data#>array['evidence','readiness','assessed',section.key]='true'::jsonb
                  and older.data#>array['evidence','readiness','sections',section.key]='25'::jsonb)
          )) as finished
      from private.prephub_live_deliveries d group by d.event_date order by d.event_date desc limit 12
    ) s),
    'log',(select coalesce(jsonb_agg(to_jsonb(s) order by created_at desc),'[]') from
      (select event_date,piece,channel,status,created_at from private.prephub_live_deliveries order by created_at desc limit 50) s),
    'registrations',(select count(distinct lead_id) from public.webinar_registrations r join public.prephub_autopilot_settings a on a.id and a.intro_webinar=r.webinar_id
      where r.source='prephub-live' and timezone('America/New_York',r.session_at)::date=next_date),
    'joins',(select count(*) from private.prephub_live_joins where event_date=next_date)
  ) into result;
  return result;
end
$$;
revoke all on function public.prephub_live_sequence_manager(jsonb) from public,anon;
grant execute on function public.prephub_live_sequence_manager(jsonb) to authenticated,service_role;

create function private.prephub_live_slots(p_event date)
returns table(piece text, channel text, due_at timestamptz, expires_at timestamptz) language sql stable set search_path='' as $$
  select v.piece,v.channel,(p_event+v.days+v.at) at time zone 'America/New_York',
    case when v.piece in ('hourSms','quarterSms') then ((p_event+v.at) at time zone 'America/New_York')+interval '10 minutes'
      else (p_event+v.days+1)::timestamp at time zone 'America/New_York' end
  from (values ('invite28','email',-28,time '10:00'),('invite21','email',-21,time '10:00'),
    ('invite14','email',-14,time '10:00'),('invite7','email',-7,time '10:00'),
    ('tomorrowEmail','email',-1,time '10:00'),('tomorrowSms','sms',-1,time '10:00'),('todayEmail','email',0,time '09:00'),
    ('hourSms','sms',0,time '18:00'),('quarterSms','sms',0,time '18:45'),
    ('replay','email',1,time '10:00'),('thanks','email',1,time '10:00')) v(piece,channel,days,at)
$$;

create function private.prephub_live_email_ok(p_lead uuid,p_email text) returns boolean
language sql stable set search_path='' as $$
  select coalesce(p_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$',false)
    and not exists(select from public.prephub_email_suppressions s where s.email=lower(p_email))
    and not exists(select from public.prephub_leads l left join public.prephub_phone_suppressions p
      on p.phone=private.prephub_e164(l.phone) left join private.prephub_sms_suppression t
      on t.phone=private.prephub_e164(l.phone) and t.stopped where l.id=p_lead and (p.phone is not null or t.phone is not null))
    and exists(select from public.prephub_leads l where l.id=p_lead
      and l.assessment#>'{marketing_email_consent,opted_in}'='true'
      and l.assessment#>>'{marketing_email_consent,email}'=lower(p_email)
      and l.assessment#>>'{marketing_email_consent,version}'='2026-12-02'
      and l.assessment#>>'{marketing_email_consent,recorded_at}' is not null)
    and not exists(select from public.prephub_leads l where l.id=p_lead and lower(l.first_name)='test' and lower(l.last_name)='idontlikespam')
$$;

create function private.prephub_live_regular_days(p_lead uuid,p_day date) returns integer
language sql stable set search_path='' as $$
  select count(distinct timezone('America/New_York',coalesce(sent_at,available_at,created_at))::date)::integer
    from public.prephub_audit_outbox
    where lead_id=p_lead and event_key like 'nancy:%'
      and status not in ('failed','suppressed','canceled')
      and timezone('America/New_York',coalesce(sent_at,available_at,created_at))::date
        between date_trunc('week',p_day::timestamp)::date and p_day
$$;

create function public.prephub_live_due(p_sms boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg private.prephub_live_sequence; result jsonb; today date := timezone('America/New_York',now())::date;
begin
  if not pg_try_advisory_xact_lock(59212040) then return '[]'; end if;
  select * into cfg from private.prephub_live_sequence;
  if not cfg.enabled then return '[]'; end if;
  with room as (
    select s.intro_webinar as id, r.invite_key from public.prephub_autopilot_settings s
    join public.webinar_live_rooms r on r.webinar_id=s.intro_webinar
    where s.id and s.intro_webinar is distinct from s.dpa_webinar
  ), dates as (
    select distinct private.prephub_live_date((today+make_interval(months=>n))::date) as event_date
    from generate_series(-1,1) n
  ), candidates as (
    select distinct on (coalesce(case when t.channel='email' then nullif(lower(l.email),'') else nullif(private.prephub_e164(l.phone),'') end,l.id::text),d.event_date,t.piece) l.id,l.email,private.prephub_e164(l.phone) as phone,
      room.id as room,room.invite_key,d.event_date,t.piece,t.channel,t.due_at
    from dates d cross join lateral private.prephub_live_slots(d.event_date) t cross join room
    join public.prephub_leads l on l.nurture_track='prephub'
    left join public.lead_operations o on o.lead_id=l.id
    where d.event_date>=date '2026-12-29' and now()>=t.due_at and now()<t.expires_at
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
      and not exists(select from private.prephub_live_deliveries x join public.prephub_leads prior on prior.id=x.lead_id
        where x.event_date=d.event_date and x.piece=t.piece and
          (x.lead_id=l.id or t.channel='email' and lower(prior.email)=lower(l.email)
          or t.channel='sms' and private.prephub_e164(prior.phone)=private.prephub_e164(l.phone)))
      and private.prephub_live_regular_days(l.id,today) + (select count(distinct timezone('America/New_York',x.due_at)::date)
        from private.prephub_live_deliveries x where x.lead_id=l.id and x.status in ('sending','accepted','uncertain')
          and timezone('America/New_York',x.due_at)::date between date_trunc('week',today::timestamp)::date and today-1) < 3
      and not exists(select from public.prephub_audit_outbox x where x.lead_id=l.id and x.event_key like 'nancy:%'
        and x.status not in ('failed','suppressed','canceled')
        and timezone('America/New_York',coalesce(x.sent_at,x.available_at,x.created_at))::date=today)
      and (t.channel='email' and private.prephub_live_email_ok(l.id,l.email) or
        t.channel='sms' and p_sms and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
          and not exists(select from public.prephub_email_suppressions x where x.email=lower(l.email))
          and case when (l.assessment->>'timezone') in (select name from pg_timezone_names)
            then timezone(l.assessment->>'timezone',now())::time >= time '08:00' and timezone(l.assessment->>'timezone',now())::time < time '20:00'
            else false end
          and (t.piece<>'tomorrowSms' or not private.prephub_live_email_ok(l.id,l.email)))
      and (t.piece<>'replay' or cfg.replay_links ? d.event_date::text)
      and case when t.piece in ('replay','thanks') then (t.piece='thanks') = (
        exists(select from private.prephub_live_joins j where j.event_date=d.event_date and j.lead_id=l.id)
        or exists(select from public.webinar_registrations r where r.webinar_id=room.id and r.lead_id=l.id
          and timezone('America/New_York',r.session_at)::date=d.event_date and r.attended_at is not null))
        else true end
    order by coalesce(case when t.channel='email' then nullif(lower(l.email),'') else nullif(private.prephub_e164(l.phone),'') end,l.id::text),d.event_date,t.piece,l.created_at desc,l.id
      ), eligible as (
    select distinct on (c.id,case when c.piece in ('hourSms','quarterSms') then c.piece else 'daily' end) c.*
    from candidates c where c.piece in ('hourSms','quarterSms') or not exists (
      select from private.prephub_live_deliveries x where x.lead_id=c.id and x.status in ('sending','accepted','uncertain')
        and timezone('America/New_York',x.due_at)::date=today)
    order by c.id,case when c.piece in ('hourSms','quarterSms') then c.piece else 'daily' end,c.event_date,c.due_at
  ), batch as (
    select * from eligible order by due_at,id limit 25
  ), inserted as (
    insert into private.prephub_live_deliveries(lead_id,event_date,piece,channel,due_at)
    select id,event_date,piece,channel,due_at from batch
    on conflict(lead_id,event_date,piece) do nothing returning *
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'event',i.event_date,'piece',i.piece,'channel',i.channel,
    'email',b.email,'phone',b.phone,'room',b.room,'invite',b.invite_key,'edit',cfg.templates->i.piece,
    'replay',cfg.replay_links->>i.event_date::text)), '[]') into result
  from inserted i join batch b on (b.id,b.event_date,b.piece)=(i.lead_id,i.event_date,i.piece);
  return result;
end
$$;

create function public.prephub_live_delivery_result(p_id uuid,p_status text,p_provider text default null)
returns void language sql security definer set search_path='' as $$
  update private.prephub_live_deliveries set status=p_status,provider_id=p_provider,
    accepted_at=case when p_status='accepted' then now() end where id=p_id and status='sending'
$$;

create function public.prephub_live_tracking(p_id uuid,p_action text,p_session uuid default null,p_join uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.prephub_live_deliveries; cfg private.prephub_live_sequence; room record; ts timestamptz; r jsonb;
begin
  select * into d from private.prephub_live_deliveries where id=p_id;
  if not found then return null; end if;
  select * into cfg from private.prephub_live_sequence;
  select a.intro_webinar as id,w.invite_key,w.session_id,w.state into room from public.prephub_autopilot_settings a
    join public.webinar_live_rooms w on w.webinar_id=a.intro_webinar where a.id and a.intro_webinar is distinct from a.dpa_webinar;
  if not found then return null; end if;
  ts:=(d.event_date+time '19:00') at time zone 'America/New_York';
  case p_action
    when 'open' then update private.prephub_live_deliveries set opened_at=coalesce(opened_at,now()) where id=p_id;
    when 'join' then update private.prephub_live_deliveries set clicked_at=coalesce(clicked_at,now()) where id=p_id;
    when 'register' then
      if now()>ts+interval '2 hours' then return null; end if;
      r:=public.reserve_monthly_prephub_live(room.id,d.lead_id,ts,'',false);
      update private.prephub_live_deliveries set clicked_at=coalesce(clicked_at,now()) where id=p_id;
    when 'replay' then update private.prephub_live_deliveries set replay_at=coalesce(replay_at,now()),clicked_at=coalesce(clicked_at,now()) where id=p_id;
    when 'joined' then
      if room.state<>'live' or p_session is distinct from room.session_id or p_join is null or now()<ts-interval '30 minutes' or now()>ts+interval '3 hours' then return null; end if;
      insert into private.prephub_live_joins(event_date,lead_id,session_id,join_id)
        values(d.event_date,d.lead_id,p_session,p_join) on conflict do nothing;
      update public.webinar_registrations set attended_at=coalesce(attended_at,now()) where webinar_id=room.id and lead_id=d.lead_id and session_at=ts and source='prephub-live';
    when 'details' then null;
    else return null;
  end case;
  return jsonb_build_object('room',room.id,'invite',room.invite_key,'session',room.session_id,'event',d.event_date,'replay',cfg.replay_links->>d.event_date::text);
end
$$;

revoke all on function public.prephub_live_due(boolean),public.prephub_live_delivery_result(uuid,text,text),public.prephub_live_tracking(uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.prephub_live_due(boolean),public.prephub_live_delivery_result(uuid,text,text),public.prephub_live_tracking(uuid,text,uuid,uuid) to service_role;

create function public.prephub_live_sequence_enabled() returns boolean
language sql stable security definer set search_path='' as $$
  select enabled from private.prephub_live_sequence
$$;
revoke all on function public.prephub_live_sequence_enabled() from public,anon,authenticated;
grant execute on function public.prephub_live_sequence_enabled() to service_role;

create function private.prephub_live_reserves_day(p_lead uuid,p_day date) returns boolean
language sql stable set search_path='' as $$
  select (select enabled from private.prephub_live_sequence)
    and exists(select from public.prephub_leads l where l.id=p_lead and l.nurture_track='prephub'
      and private.prephub_live_email_ok(l.id,l.email))
    and exists(select from generate_series(-1,1) n
      cross join lateral (select private.prephub_live_date((p_day+make_interval(months=>n))::date) as event_date) e
      cross join lateral private.prephub_live_slots(e.event_date) s
      where e.event_date>=date '2026-12-29' and s.channel='email'
        and timezone('America/New_York',s.due_at)::date=p_day)
$$;

create function private.prephub_live_used_days(p_lead uuid,p_day date) returns integer
language sql stable set search_path='' as $$
  select count(distinct timezone('America/New_York',due_at)::date)::integer from private.prephub_live_deliveries
  where lead_id=p_lead and status in ('sending','accepted','uncertain')
    and timezone('America/New_York',due_at)::date between date_trunc('week',p_day::timestamp)::date and p_day
$$;

create function public.prephub_live_worker_authorized(p_secret text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from vault.decrypted_secrets where name='prephub_live_sequence_worker' and decrypted_secret=p_secret)
$$;
revoke all on function public.prephub_live_worker_authorized(text) from public,anon,authenticated;
grant execute on function public.prephub_live_worker_authorized(text) to service_role;

do $$
begin
  if not exists(select from vault.secrets where name='prephub_live_sequence_worker') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'prephub_live_sequence_worker');
  end if;
end $$;
select cron.schedule('prephub-live-monthly-sequence','* * * * *',$job$
  select net.http_post(
    url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-live-sequence?action=dispatch',
    headers:=jsonb_build_object('Content-Type','application/json','x-prephub-live-worker',decrypted_secret),
    body:='{}'::jsonb,timeout_milliseconds:=55000)
  from vault.decrypted_secrets where name='prephub_live_sequence_worker'
$job$);

CREATE OR REPLACE FUNCTION private.nancy_run()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare queued_count integer;
begin
  if not pg_try_advisory_xact_lock(59212040) then return 0; end if;

  insert into private.nancy_stuck_steps as s (lead_id,step,track,due_at,reason)
  select d.lead_id,d.step,d.track,d.due_at,
    concat_ws(' · ', d.reason, d.hold_reason)
  from private.nancy_due_steps d
  on conflict(lead_id,step,due_at) do update
    set status='stuck',track=excluded.track,reason=excluded.reason
    where (s.status,s.track,s.reason) is distinct from ('stuck',excluded.track,excluded.reason);

  update private.nancy_stuck_steps s set status='resolved'
  where s.status='stuck' and not exists (
    select 1 from private.nancy_due_steps d
    where (d.lead_id,d.step,d.due_at)=(s.lead_id,s.step,s.due_at)
  );

  with candidates as materialized (
    select distinct on (d.lead_id) d.*, 'nancy:'||d.lead_id||':'||d.step||':'||
      (extract(epoch from d.due_at)::bigint)::text as event_key
    from private.nancy_due_steps d join private.nancy_stuck_steps s using (lead_id,step,due_at)
    where d.hold_reason is null and d.subject is not null and s.push_key is null
      and (d.step<>'welcome_email' or d.track<>'prephub')
      and exists(select 1 from public.prephub_autopilot_settings a
        where a.id and a.enabled and a.production_released and not a.paused
          and (a.pilot_lead_id is null or a.pilot_lead_id=d.lead_id))
      and (not coalesce((select enabled from private.prephub_live_sequence),false)
        or (not private.prephub_live_reserves_day(d.lead_id,timezone('America/New_York',now())::date)
          and private.prephub_live_regular_days(d.lead_id,timezone('America/New_York',now())::date)
            + private.prephub_live_used_days(d.lead_id,timezone('America/New_York',now())::date)<3
          and not exists(select from public.prephub_audit_outbox x where x.lead_id=d.lead_id and x.event_key like 'nancy:%'
            and x.status not in ('failed','suppressed','canceled')
            and timezone('America/New_York',coalesce(x.sent_at,x.available_at,x.created_at))::date=timezone('America/New_York',now())::date)))
      and not private.nancy_has_existing_touch(d.lead_id,d.step,d.due_at,null)
    order by d.lead_id,d.priority,d.due_at
  ), sent_to_queue as (
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content,available_at)
    select event_key,lead_id,'email','next_step',subject,message,now()
    from candidates order by due_at limit 30
    on conflict(event_key,channel) do nothing returning event_key
  )
  update private.nancy_stuck_steps s set push_key=c.event_key,pushed_at=now(),reason=s.reason||' · Nurture email queued'
  from candidates c join sent_to_queue q using (event_key)
  where (s.lead_id,s.step,s.due_at)=(c.lead_id,c.step,c.due_at);
  get diagnostics queued_count = row_count;
  return queued_count;
end;
$function$;
