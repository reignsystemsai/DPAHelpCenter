create function public.prephub_nurture_directory(
  p_track text default null, p_step text default null, p_offset integer default 0
) returns table (
  lead_id uuid, name text, tracks text[], next_step text, next_at timestamptz,
  step_status text, emails bigint, engaged_emails bigint, calls bigint, transfers integer
)
language sql stable security definer set search_path = '' as $$
  select l.id, concat_ws(' ', l.first_name, l.last_name), membership.tracks,
    coalesce(next_job.step_key, a.next_action_type), coalesce(next_job.due_at, a.next_action_at),
    matched.status, counts.emails, counts.engaged_emails, counts.calls, coalesce(a.transfer_count,0)
  from public.prephub_leads l
  left join public.prephub_autopilot_leads a on a.lead_id=l.id
  left join public.lead_operations o on o.lead_id=l.id
  cross join lateral (
    select array_remove(array[
      case when l.nurture_track='dpa' then 'dpa' else 'prephub' end,
      case when a.legacy_at is not null then 'welcome-back' end,
      case when l.nurture_track='prephub' or exists (
        select 1 from public.prephub_autopilot_jobs j where j.lead_id=l.id and j.step_key like 'webinar-live-%'
      ) then 'webinar-buildup' end,
      case when exists (
        select 1 from public.webinar_registrations w where w.lead_id=l.id
          or (w.lead_id is null and lower(w.email)=lower(nullif(l.email,'')))
      ) then 'webinar-registered' end
    ],null) as tracks
  ) membership
  left join lateral (
    select j.step_key,j.due_at from public.prephub_autopilot_jobs j
    where j.lead_id=l.id and j.status in ('pending','working')
    order by j.due_at,j.id limit 1
  ) next_job on true
  left join lateral (
    select j.status from public.prephub_autopilot_jobs j
    where j.lead_id=l.id and p_step is not null
      and (j.step_key=p_step or left(j.step_key,length(p_step)+1)=p_step||'-')
    order by j.due_at desc,j.id desc limit 1
  ) matched on true
  cross join lateral (
    select count(*) filter (where c.channel='email' and c.direction='outbound') as emails,
      count(*) filter (where c.channel='email' and c.status in ('opened','clicked')) as engaged_emails,
      (select count(*) from public.daisy_crm_actions d where d.kind='call' and d.lead_id=l.id
        and (d.provider_id is not null or d.status='completed'))
      + count(*) filter (where c.channel='call' and c.provider='helux') as calls
    from public.lead_communications c where c.lead_id=l.id
  ) counts
  where (select private.is_manager()) and o.archived_at is null and o.deleted_at is null
    and (p_track is null or p_track=any(membership.tracks))
    and (p_step is null or matched.status is not null)
  order by coalesce(next_job.due_at,a.next_action_at) nulls last, l.created_at desc,l.id
  limit 51 offset greatest(p_offset,0);
$$;

create function public.prephub_nurture_timeline(
  p_lead uuid, p_before timestamptz default null, p_before_key text default null
) returns table (event_id text, event_at timestamptz, kind text, detail jsonb)
language sql stable security definer set search_path = '' as $$
  with lead as (
    select l.id,l.email,l.assessment,l.created_at,
      exists(select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner') as owner
    from public.prephub_leads l
    where l.id=p_lead and (select private.is_manager())
  ), events as (
    select 'comm:'||c.id event_id,c.occurred_at event_at,
      case when c.channel='call' then 'helux-call' else c.channel end kind,
      jsonb_strip_nulls(jsonb_build_object('id',c.id,'label',c.subject,'status',c.status,'summary',c.summary,
        'step',c.template_key,'direction',c.direction,'opened',c.metadata->'resend_open_seen',
        'event',c.metadata->>'resend_event','transfer',c.metadata->>'doug_transfer_status',
        'keyword',c.metadata->>'instagram_keyword')) detail
    from lead l join public.lead_communications c on c.lead_id=l.id
    where c.channel in ('email','sms','text','call')
      and (c.channel<>'call' or c.provider='helux')

    union all
    select 'daisy:'||d.id,coalesce(d.executed_at,d.created_at),'call',
      jsonb_strip_nulls(jsonb_build_object('id',d.id,'status',coalesce(d.result->>'outcome',d.result->>'call_status',d.status),
        'summary',d.result->>'summary','seconds',d.result->'duration_seconds',
        'transfer',coalesce(d.result->>'doug_transfer_status',d.result->>'transfer_result'),
        'transfer_seconds',d.result->'doug_transfer_seconds','transcript',case when l.owner then d.result->'transcript' end,
        'recorded',l.owner and d.result->>'recording_status'='completed'))
    from lead l join public.daisy_crm_actions d on d.lead_id=l.id and d.kind='call'
    where d.provider_id is not null or d.status in ('executing','submitted','completed','needs_review')

    union all
    select 'job:'||j.id,j.updated_at,'step',
      jsonb_strip_nulls(jsonb_build_object('step',j.step_key,'status',j.status,'due_at',j.due_at,
        'channel',j.channel,'summary',j.detail))
    from lead l join public.prephub_autopilot_jobs j on j.lead_id=l.id
    where j.status in ('blocked','canceled','needs_review') or j.channel='task'

    union all
    select 'video:'||v.id||':'||activity.action,activity.at,'video',
      jsonb_build_object('label',v.slot,'status',activity.action)
    from lead l join public.prephub_autopilot_video_links v on v.lead_id=l.id
    cross join lateral (values ('clicked',v.clicked_at),('watched 50%',v.half_at),('completed',v.completed_at)) activity(action,at)
    where activity.at is not null

    union all
    select 'webinar:'||w.id||':'||activity.action,activity.at,'webinar',
      jsonb_strip_nulls(jsonb_build_object('label',b.title,'status',activity.action,
        'seconds',w.watched_seconds,'watched_percent',w.watched_percent))
    from lead l join public.webinar_registrations w on w.lead_id=l.id
      or (w.lead_id is null and lower(w.email)=lower(nullif(l.email,'')))
    join public.webinars b on b.id=w.webinar_id
    cross join lateral (values ('registered',w.created_at),('attended',w.attended_at),('CTA clicked',w.cta_clicked_at)) activity(action,at)
    where activity.at is not null

    union all
    select 'webinar-watch:'||w.webinar_id||':'||w.kind||':'||w.watch_id::text,w.started_at,'webinar',
      jsonb_build_object('label',b.title,'status',case when w.watched_seconds>0 then 'watched' else 'opened' end,'seconds',w.watched_seconds)
    from lead l join public.webinar_watch_sessions w on w.lead_id=l.id
    join public.webinars b on b.id=w.webinar_id

    union all
    select 'instagram-manual:'||c.id,c.observed_at,'instagram',jsonb_build_object('keyword',c.keyword)
    from lead l join public.prephub_instagram_comments c on c.lead_id=l.id

    union all
    select 'instagram:'||l.id,l.created_at,'instagram',
      jsonb_build_object('keyword',upper(coalesce(l.assessment->>'instagram_keyword',l.assessment#>>'{manychat,keyword}')))
    from lead l where upper(coalesce(l.assessment->>'instagram_keyword',l.assessment#>>'{manychat,keyword}'))
      in ('START','PREPHUB','STARTED')
  )
  select e.event_id,e.event_at,e.kind,e.detail from events e
  where e.event_at is not null
    and (p_before is null or (e.event_at,e.event_id)<(p_before,p_before_key))
  order by e.event_at desc,e.event_id desc limit 51;
$$;

revoke all on function public.prephub_nurture_directory(text,text,integer), public.prephub_nurture_timeline(uuid,timestamptz,text)
  from public, anon, authenticated;
grant execute on function public.prephub_nurture_directory(text,text,integer), public.prephub_nurture_timeline(uuid,timestamptz,text)
  to authenticated;
