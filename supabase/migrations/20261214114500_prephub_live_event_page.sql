alter table private.prephub_live_sequence add column video_url text, add column sms_released boolean not null default false;

create function public.prephub_live_event_details(p_date date)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('event',p_date,'start',(p_date+time '19:00') at time zone 'America/New_York',
    'room',a.intro_webinar,'invite',w.invite_key,'session',w.session_id,'state',w.state,
    'video',s.video_url,'replay',s.replay_links->>p_date::text)
  from private.prephub_live_sequence s cross join public.prephub_autopilot_settings a
  join public.webinar_live_rooms w on w.webinar_id=a.intro_webinar
  where a.id and a.intro_webinar is distinct from a.dpa_webinar
    and p_date=private.prephub_live_date(p_date) and p_date>=date '2026-12-29'
$$;

create function public.prephub_live_guest_attended(p_registration uuid,p_date date,p_session uuid,p_join uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.webinar_registrations%rowtype; cfg jsonb;
begin
  cfg:=public.prephub_live_event_details(p_date);
  if cfg is null or cfg->>'state'<>'live' or (cfg->>'session')::uuid is distinct from p_session
      or now() not between (cfg->>'start')::timestamptz-interval '5 minutes' and (cfg->>'start')::timestamptz+interval '3 hours' then return false; end if;
  select * into r from public.webinar_registrations where id=p_registration and source='prephub-live'
    and webinar_id=(cfg->>'room')::uuid and session_at=(cfg->>'start')::timestamptz;
  if not found then return false; end if;
  update public.webinar_registrations set attended_at=coalesce(attended_at,now()) where id=r.id;
  if r.lead_id is not null then
    insert into private.prephub_live_joins(event_date,lead_id,session_id,join_id)
      values(p_date,r.lead_id,p_session,p_join) on conflict do nothing;
  end if;
  return true;
end
$$;

create function private.prephub_live_event_email_ok(p_lead uuid,p_email text,p_room uuid,p_date date,p_piece text)
returns boolean language sql stable set search_path='' as $$
  select private.prephub_live_email_ok(p_lead,p_email) or (
    p_piece in ('tomorrowEmail','todayEmail','replay','thanks')
    and exists(select 1 from public.webinar_registrations r where r.lead_id=p_lead and lower(r.email)=lower(p_email)
      and r.webinar_id=p_room and r.session_at=((p_date+time '19:00') at time zone 'America/New_York') and r.source='prephub-live')
    and not exists(select 1 from public.prephub_email_suppressions s where s.email=lower(p_email))
    and not exists(select 1 from public.prephub_leads l left join public.prephub_phone_suppressions p
      on p.phone=private.prephub_e164(l.phone) left join private.prephub_sms_suppression t
      on t.phone=private.prephub_e164(l.phone) and t.stopped
      where l.id=p_lead and (p.phone is not null or t.phone is not null or (lower(l.first_name)='test' and lower(l.last_name)='idontlikespam')))
  )
$$;
revoke all on function public.prephub_live_event_details(date),public.prephub_live_guest_attended(uuid,date,uuid,uuid) from public,anon,authenticated;
grant execute on function public.prephub_live_event_details(date),public.prephub_live_guest_attended(uuid,date,uuid,uuid) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('prephub-live-event-media','prephub-live-event-media',true,52428800,array['video/mp4','video/webm'])
on conflict(id) do nothing;
create policy "Owner can upload PREPHUB Live event video" on storage.objects for insert to authenticated
with check(bucket_id='prephub-live-event-media' and exists(select 1 from public.manager_members where user_id=auth.uid() and active and role='owner'));

CREATE OR REPLACE FUNCTION public.prephub_live_sequence_manager(p_change jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if p_change ? 'video' and coalesce(p_change->>'video','') !~ '^$|^https://[^[:space:]]+
      enabled=coalesce((p_change->>'enabled')::boolean,enabled),
      templates=coalesce(p_change->'templates',templates),
      replay_links=case when p_change ? 'replay' then replay_links || jsonb_build_object(p_change->>'event',p_change->>'replay') else replay_links end;
  end if;
  select * into settings from private.prephub_live_sequence;
  select min(date) into next_date from (
    select private.prephub_live_date((today + make_interval(months => n))::date) as date from generate_series(0,12) n
  ) d where (date+time '19:00') at time zone 'America/New_York'>now();
  select jsonb_build_object('enabled', settings.enabled,'video',settings.video_url,'templates',settings.templates,'replays',settings.replay_links,'event',next_date,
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
$function$
 then
      raise exception 'Enter a valid video URL';
    end if;
    update private.prephub_live_sequence set
      video_url=case when p_change ? 'video' then nullif(p_change->>'video','') else video_url end,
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
$function$;

CREATE OR REPLACE FUNCTION public.prephub_live_due(p_sms boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    join public.prephub_leads l on (l.nurture_track='prephub' or (t.channel='email' and t.piece in ('tomorrowEmail','todayEmail','replay','thanks')
      and exists(select 1 from public.webinar_registrations r where r.lead_id=l.id and r.webinar_id=room.id
        and r.session_at=((d.event_date+time '19:00') at time zone 'America/New_York') and r.source='prephub-live')))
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
      and (t.channel='email' and private.prephub_live_event_email_ok(l.id,l.email,room.id,d.event_date,t.piece) or
        t.channel='sms' and p_sms and cfg.sms_released and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
          and not exists(select from public.prephub_email_suppressions x where x.email=lower(l.email))
          and case when (l.assessment->>'timezone') in (select name from pg_timezone_names)
            then timezone(l.assessment->>'timezone',now())::time >= time '08:00' and timezone(l.assessment->>'timezone',now())::time < time '20:00'
            else false end
          and (t.piece<>'tomorrowSms' or not private.prephub_live_event_email_ok(l.id,l.email,room.id,d.event_date,'tomorrowEmail')))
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
$function$;


create or replace function public.prephub_live_email_first_name(p_delivery uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce(l.first_name,'') from private.prephub_live_deliveries d
  join public.prephub_leads l on l.id=d.lead_id where d.id=p_delivery
$$;
