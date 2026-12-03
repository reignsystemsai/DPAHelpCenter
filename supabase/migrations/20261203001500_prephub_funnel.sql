create table public.prephub_funnel_milestones (
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  stage text not null check(stage in ('25','50','75','100','preapproved','contract','closed')),
  reached_at timestamptz not null,
  primary key(lead_id,stage)
);
alter table public.prephub_funnel_milestones enable row level security;
revoke all on public.prephub_funnel_milestones from public,anon,authenticated;

create function private.record_prephub_funnel_readiness() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.prephub_funnel_milestones(lead_id,stage,reached_at)
  select new.id,threshold::text,now()
  from unnest(array[25,50,75,100]) threshold
  where new.current_readiness_score >= threshold
    and (tg_op='INSERT' or coalesce(old.current_readiness_score,0)<threshold)
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.record_prephub_funnel_readiness() from public,anon,authenticated;
create trigger prephub_funnel_readiness after insert or update of current_readiness_score on public.prephub_leads
for each row execute function private.record_prephub_funnel_readiness();

create function private.record_prephub_funnel_pipeline() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.prephub_funnel_milestones(lead_id,stage,reached_at)
  select new.lead_id,stage,now()
  from (values ('preapproved',new.preapproval_received is true),
    ('contract',new.pipeline_stage='Under Contract'),('closed',new.pipeline_stage='Closed Date')) v(stage,reached)
  where reached
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.record_prephub_funnel_pipeline() from public,anon,authenticated;
create trigger prephub_funnel_pipeline after insert or update of pipeline_stage,preapproval_received on public.lead_operations
for each row execute function private.record_prephub_funnel_pipeline();

create table public.prephub_instagram_comments (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  keyword text not null check(keyword in ('START','PREPHUB','STARTED')),
  observed_at timestamptz not null default now(),
  recorded_by uuid not null default auth.uid() references auth.users(id),
  unique(lead_id,keyword)
);
alter table public.prephub_instagram_comments enable row level security;
revoke all on public.prephub_instagram_comments from public,anon,authenticated;
grant select on public.prephub_instagram_comments to authenticated;
grant insert(lead_id,keyword) on public.prephub_instagram_comments to authenticated;
create policy instagram_comments_manager_read on public.prephub_instagram_comments
  for select to authenticated using ((select private.is_manager()));
create policy instagram_comments_manager_record on public.prephub_instagram_comments
  for insert to authenticated with check ((select private.is_manager()) and recorded_by=(select auth.uid()));

create function public.prephub_funnel_rows(
  p_from date default null,p_to date default null,p_track text default null,p_state text default null,
  p_source text default null,p_offset integer default 0
) returns table (
  lead_id uuid, name text, source text, state text, primary_track text,
  milestones jsonb, historical_score integer, application_started boolean, preapproved boolean, under_contract boolean,
  closed boolean, last_progress timestamptz, channels jsonb
)
language sql stable security definer set search_path='' as $$
 with cohort as (
   select l.*,a.legacy_at,a.last_prephub_activity_at,o.app_started,o.preapproval_received,o.pipeline_stage,
     coalesce(nullif(l.assessment->>'utm_campaign',''),nullif(l.assessment->>'campaign',''),
       nullif(l.assessment->>'utm_source',''),nullif(l.assessment->>'source',''),'Unknown') attribution
   from public.prephub_leads l
   left join public.prephub_autopilot_leads a on a.lead_id=l.id
   left join public.lead_operations o on o.lead_id=l.id
   where (select private.is_manager()) and o.archived_at is null and o.deleted_at is null
     and (p_from is null or l.created_at >= (p_from::timestamp at time zone 'America/New_York'))
     and (p_to is null or l.created_at < ((p_to+1)::timestamp at time zone 'America/New_York'))
     and (p_track is null or p_track=l.nurture_track or p_track='welcome-back' and a.legacy_at is not null)
     and (p_state is null or p_state=coalesce(l.nurture_state,'unknown'))
     and (p_source is null or position(lower(p_source) in lower(coalesce(l.assessment->>'utm_campaign','')||' '||
       coalesce(l.assessment->>'campaign','')||' '||coalesce(l.assessment->>'utm_source','')||' '||
       coalesce(l.assessment->>'source','')||' '||coalesce(l.assessment->>'landing_page','')))>0
       or lower(p_source)='unknown' and not (coalesce(l.assessment,'{}'::jsonb) ?| array['utm_campaign','campaign','utm_source','source','landing_page']))
   order by l.created_at desc,l.id
   limit 501 offset greatest(p_offset,0)
 )
 select l.id,concat_ws(' ',l.first_name,l.last_name),l.attribution,coalesce(l.nurture_state,'unknown'),
   l.nurture_track,coalesce(m.history,'{}'::jsonb)||jsonb_strip_nulls(jsonb_build_object(
     'new',l.created_at,'contacted',least(mail.first_delivered,call.first_answered),
     'watched',least(video.first_watched,webinar.first_watched),'login',l.claimed_at,'100',coalesce(l.dpa_entered_at,(m.history->>'100')::timestamptz),
     'application',app.first_saved
   )),
   greatest(coalesce(l.initial_readiness_score,0),coalesce(l.current_readiness_score,0)),
   coalesce(l.app_started,false),coalesce(l.preapproval_received,false),
   coalesce(l.pipeline_stage in ('Under Contract','Clear to Close','Closed Date'),false),
   coalesce(l.pipeline_stage='Closed Date',false),
   greatest(l.created_at,l.claimed_at,l.last_prephub_activity_at,app.first_saved,m.latest,video.latest,webinar.first_watched),
   jsonb_build_object(
     'email_delivered',mail.delivered,'email_opened',mail.opened,'email_clicked',mail.clicked,
     'video_watched',video.watched+webinar.on_demand,
     'calls_placed',call.placed+mail.helux_calls,'calls_answered',call.answered+mail.helux_answered,
     'calls_voicemail',call.voicemail+mail.helux_voicemail,'transfers_answered',call.bridged+mail.helux_bridged,
     'transfers_missed',call.missed+mail.helux_missed,'opt_out',coalesce(pref.stopped,false) or call.stopped,
     'texts_sent',mail.texts,'live_invites',mail.invites,'webinar_registered',webinar.registrations,
     'webinar_attended',webinar.attended,'webinar_replays',webinar.replays,
     'comment_start','START'=any(ig.keywords),'comment_prephub','PREPHUB'=any(ig.keywords),'comment_started','STARTED'=any(ig.keywords)
   )
 from cohort l
 left join lateral (
   select jsonb_object_agg(stage,reached_at) as history,max(reached_at) latest
   from public.prephub_funnel_milestones where lead_id=l.id
 ) m on true
 left join lateral (
   select min(occurred_at) filter(where channel='email' and direction='outbound' and status in ('delivered','opened','clicked')) first_delivered,
     count(*) filter(where channel='email' and direction='outbound' and status in ('delivered','opened','clicked')) delivered,
     count(*) filter(where channel='email' and direction='outbound' and (status='opened' or metadata->>'resend_open_seen'='true')) opened,
     count(*) filter(where channel='email' and direction='outbound' and status='clicked') clicked,
     count(*) filter(where channel in ('sms','text') and direction='outbound' and status in ('sent','delivered')) texts,
     count(*) filter(where template_key like 'prephub_autopilot_webinar-live-%' and direction='outbound'
       and status in ('sent','delivered','opened','clicked')) invites,
     count(*) filter(where channel='call' and provider='helux' and direction='outbound') helux_calls,
     count(*) filter(where channel='call' and provider='helux' and direction='outbound' and status='answered') helux_answered,
     count(*) filter(where channel='call' and provider='helux' and direction='outbound' and status='voicemail') helux_voicemail,
     count(*) filter(where channel='call' and provider='helux' and metadata->>'doug_transfer_status' in ('bridged','answered')) helux_bridged,
     count(*) filter(where channel='call' and provider='helux' and metadata->>'doug_transfer_status' in ('no-answer','busy','failed','voicemail')) helux_missed
   from public.lead_communications c where c.lead_id=l.id
 ) mail on true
 left join lateral (
   select count(*) placed,count(*) filter(where answered) answered,
     min(at) filter(where answered) first_answered,
     count(*) filter(where outcome='voicemail') voicemail,
     count(*) filter(where handoff in ('bridged','answered')) bridged,
     count(*) filter(where handoff in ('no-answer','no_answer','busy','failed','voicemail')) missed,
     coalesce(bool_or(outcome in ('stop','opted_out','do_not_call','wrong_number','not_interested')),false) stopped
   from (
     select coalesce(d.executed_at,d.created_at) at,d.result->>'outcome' outcome,
       coalesce(d.result->>'doug_transfer_status',d.result->>'transfer_result') handoff,
       case when jsonb_typeof(d.result->'transcript')='array' then exists(
         select 1 from jsonb_array_elements(d.result->'transcript') turn where turn->>'role'='client'
       ) else d.result->>'outcome' in ('answered','transferred') end answered
     from public.daisy_crm_actions d where d.kind='call' and d.lead_id=l.id and d.provider_id is not null
   ) outcomes
 ) call on true
 left join lateral (
   select min(coalesce(v.half_at,v.completed_at)) first_watched,
     max(greatest(v.half_at,v.completed_at)) latest,count(*) watched
   from public.prephub_autopilot_video_links v where v.lead_id=l.id and coalesce(v.half_at,v.completed_at) is not null
 ) video on true
 left join lateral (
   select count(*) on_demand,count(*) filter(where w.kind='on_demand' and exists (select 1 from public.webinar_live_rooms room where room.webinar_id=w.webinar_id)) replays,min(w.started_at) first_watched,
     (select count(*) from public.webinar_registrations r where r.lead_id=l.id or (r.lead_id is null and lower(r.email)=lower(nullif(l.email,'')))) registrations,
     (select count(*) from public.webinar_registrations r where (r.lead_id=l.id or (r.lead_id is null and lower(r.email)=lower(nullif(l.email,'')))) and r.attended_at is not null) attended
   from public.webinar_watch_sessions w where w.lead_id=l.id and w.watched_seconds>0
 ) webinar on true
 left join lateral (
   select min(occurred_at) first_saved from public.prephub_application_audit
   where lead_id=l.id and event in ('created','submitted')
 ) app on true
 left join lateral (
   select (a.stop_reason is not null) stopped from public.prephub_autopilot_leads a where a.lead_id=l.id
 ) pref on true
 left join lateral (
   select array(
     select c.keyword from public.prephub_instagram_comments c where c.lead_id=l.id
     union select upper(coalesce(l.assessment->>'instagram_keyword',l.assessment#>>'{manychat,keyword}'))
   ) keywords
 ) ig on true
 order by l.created_at desc,l.id;
$$;
revoke all on function public.prephub_funnel_rows(date,date,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.prephub_funnel_rows(date,date,text,text,text,integer) to authenticated;
