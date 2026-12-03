create or replace function public.prephub_sms_claim() returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  released timestamptz;
  jobs jsonb;
begin
  select activated_at into released from private.prephub_sms_release;
  if released is null or not pg_try_advisory_xact_lock(59209021) then return '[]'::jsonb; end if;
  update private.prephub_sms_queue set status='canceled',detail='Expired before delivery' where status='queued' and expires_at<=now();
  with permitted as (
    select l.*,private.prephub_e164(l.phone) as sms_phone
    from public.prephub_autopilot_snapshot l
    where l.assessment #> '{sms_consent,opted_in}'='true'::jsonb and private.prephub_e164(l.phone)<>'+16892828783'
      and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
  ), candidates as (
    select l.id,l.sms_phone,'welcome:'||l.id as event_key,'welcome' as kind,l.created_at as due_at,l.created_at+interval '1 day' as expires_at,null::uuid as registration_id
    from permitted l where l.created_at>=released and l.created_at>now()-interval '1 day' and l.nurture_track='prephub'
    union all
    select l.id,l.sms_phone,'missed:'||c.id,'step',c.updated_at,c.updated_at+interval '1 day',null::uuid
    from permitted l join public.daisy_crm_actions c on c.lead_id=l.id
    where c.kind='call' and (c.result->>'call_status'='no-answer' or c.result->>'outcome'='voicemail')
      and c.updated_at>=greatest(released,now()-interval '1 day') and l.nurture_track='prephub'
    union all
    select l.id,l.sms_phone,'stall:'||l.id||':'||l.next_section||':'||
      extract(epoch from greatest(l.created_at,l.last_seen_at,l.section_completed_at))::bigint::text,
      'step',greatest(l.created_at,l.last_seen_at,l.section_completed_at)+interval '3 days',now()+interval '3 days',null::uuid
    from permitted l where l.nurture_track='prephub' and l.next_section is not null and l.claimed_at is not null
      and greatest(l.created_at,l.last_seen_at,l.section_completed_at)<=now()-interval '3 days'
      and greatest(l.created_at,l.last_seen_at,l.section_completed_at)>=released
    union all
    select l.id,l.sms_phone,'live:'||r.id,'live',r.session_at-interval '1 hour',r.session_at,r.id
    from permitted l join public.webinar_registrations r on r.lead_id=l.id
    where r.source='prephub-live' and r.session_at>now() and r.session_at<=now()+interval '1 hour'
      and (r.session_at at time zone 'America/New_York')::time=time '19:00'
      and r.tracking #> '{webinar_sms_opt_in}'='true'::jsonb and private.prephub_e164(r.phone)=l.sms_phone
  )
  insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,registration_id) select * from candidates
  on conflict(event_key) do nothing;

  with due as (
      select distinct on (q.phone) q.id,q.due_at from private.prephub_sms_queue q
      where q.status='queued' and not q.is_test and q.due_at<=now() and q.expires_at>now()
        and not exists(select 1 from private.prephub_sms_queue recent where recent.phone=q.phone and not recent.is_test
          and recent.status in ('working','sent','uncertain') and recent.attempted_at>now()-interval '3 days')
      order by q.phone,case q.kind when 'live' then 0 when 'welcome' then 1 else 2 end,q.due_at,q.id
    ), claimed as (
      update private.prephub_sms_queue q set status='working',attempted_at=now()
      where q.id in (select id from due order by due_at,id limit 5) returning q.*
    )
    select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'phone',q.phone,'kind',q.kind,'first_name',l.first_name,
      'zip',l.zip,'state',l.nurture_state,'timezone',l.assessment->>'timezone')),'[]'::jsonb)
    into jobs
    from claimed q join public.prephub_autopilot_snapshot l on l.id=q.lead_id;
  return jobs;
end;
$$;

