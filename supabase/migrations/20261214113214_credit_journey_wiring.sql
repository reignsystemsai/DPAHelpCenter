create table private.credit_journey_release (
  singleton boolean primary key default true check (singleton),
  enabled_at timestamptz
);
insert into private.credit_journey_release default values;

create table private.credit_journey_events (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  kind text not null check (kind in ('path','partner_contact','plan_started','going_well','not_started',
    'outside_delay','analysis_question','needs_person','challenge_choice','stopped','missed_call','returned','disputes_sent')),
  data jsonb not null default '{}',
  nonce uuid not null default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  unique (lead_id, nonce)
);
create index credit_journey_event_lookup on private.credit_journey_events(lead_id,occurred_at,id);

create table private.credit_journey_deliveries (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  template_id text not null references public.prephub_credit_journey_templates(id),
  channel text not null,
  event_key text not null,
  due_at timestamptz not null,
  expires_at timestamptz not null,
  test_run uuid,
  context jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','working','accepted','blocked','uncertain')),
  provider_id text,
  processed_at timestamptz
);
create unique index credit_journey_live_delivery_key on private.credit_journey_deliveries(lead_id,template_id,event_key) where test_run is null;
create unique index credit_journey_test_delivery_key on private.credit_journey_deliveries(test_run,template_id) where test_run is not null;
create index credit_journey_dispatch_order on private.credit_journey_deliveries(status,due_at);
alter table private.credit_journey_release enable row level security;
alter table private.credit_journey_events enable row level security;
alter table private.credit_journey_deliveries enable row level security;
revoke all on private.credit_journey_release,private.credit_journey_events,private.credit_journey_deliveries
  from public,anon,authenticated;

alter table public.prephub_credit_journey_templates
  add column video_slot text,
  add column no_video_body text,
  add column no_video_subject text,
  add column no_video_preview text;
grant update (no_video_body,no_video_subject,no_video_preview) on public.prephub_credit_journey_templates to authenticated;

alter table public.prephub_autopilot_videos drop constraint prephub_autopilot_videos_slot_check;
alter table public.prephub_autopilot_videos add constraint prephub_autopilot_videos_slot_check check (
  slot in ('how','credit','dti','job','taxes','documents','savings','at100',
    'credit_journey_reports','credit_journey_analysis','credit_journey_paid_plan','credit_journey_paths','credit_journey_overview'));
insert into public.prephub_autopilot_videos(slot,title) values
 ('credit_journey_reports','Credit reports how-to'),
 ('credit_journey_analysis','Free analysis explained'),
 ('credit_journey_paid_plan','How your plan works'),
 ('credit_journey_paths','Which path fits you'),
 ('credit_journey_overview','Your PREPHUB plan in 60 seconds');

update public.prephub_credit_journey_templates t
set video_slot=v.slot,no_video_body=v.fallback,no_video_subject=v.subject,no_video_preview=v.preview
from (values
 ('n-day-5-email','credit_journey_overview','Your plan is waiting. Open PREPHUB to see your readiness score, down payment assistance, and the four steps to finish your credit.','Your plan to your first home is ready','Open your PREPHUB plan'),
 ('d-day-10-email','credit_journey_paths','Which path fits you? Compare getting help from our team, using your own plan, and working through PREPHUB for free.','Not sure which credit path to choose?','Compare your three options'),
 ('a-day-5-email','credit_journey_paid_plan','Your plan is underway. Log updates in PREPHUB under Track Your Progress.','Your credit plan is underway','Track your progress'),
 ('c-day-2-email','credit_journey_reports','Love it, {{first_name}}. You’re doing it yourself for free. Start by gathering and uploading your three credit reports in PREPHUB.','Step 1: your 3 credit reports','Free · about 5 minutes'),
 ('c2-day-7-email','credit_journey_analysis','You’re one step away. Open your free credit analysis in PREPHUB to see what to fix first.','Your free credit analysis is ready','Open your next step')
) v(id,slot,fallback,subject,preview)
where t.id=v.id;

-- Old templates contain repeated labels. The decision email's buttons are ordered
-- as the four paid offers, four outside-plan choices and the free path.
update public.prephub_credit_journey_templates t set buttons=(
  select jsonb_agg(case
    when b.item->>'label'='I want to start this plan' then b.item||jsonb_build_object('url',
      '{{credit_action:'||(array['paid-self','paid-review','paid-full','paid-sweep'])[
        (select count(*)::integer from jsonb_array_elements(t.buttons) with ordinality p(item,n)
          where p.n<=b.n and p.item->>'label'='I want to start this plan')]||'}}')
    when b.item->>'label'='30 days' then b.item||'{"url":"{{credit_action:outside-30}}"}'
    when b.item->>'label'='60 days' then b.item||'{"url":"{{credit_action:outside-60}}"}'
    when b.item->>'label'='90 days' then b.item||'{"url":"{{credit_action:outside-90}}"}'
    when b.item->>'label' in ('Other','I already have a plan','Pick a new date')
      then b.item||'{"url":"{{credit_action:outside-other}}"}'
    when lower(b.item->>'label') in ('start free in prephub','i''ll do it myself — free','do it myself — free','keep going myself')
      then b.item||'{"url":"{{credit_action:free}}"}'
    when b.item->>'label'='Going well' then b.item||'{"url":"{{credit_action:going-well}}"}'
    when b.item->>'label'='Haven''t started' then b.item||'{"url":"{{credit_action:not-started}}"}'
    when coalesce(b.item->>'url','')='' then b.item||'{"url":"{{credit_url}}"}'
    else b.item end order by b.n)
  from jsonb_array_elements(t.buttons) with ordinality b(item,n)
) where jsonb_array_length(t.buttons)>0;

create function public.prephub_credit_journey_released(p_lead uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.credit_journey_release r
    join public.prephub_leads l on l.id=p_lead and l.created_at>=r.enabled_at
    where r.singleton and r.enabled_at<=now() and not private.prephub_report_cohort(l.id));
$$;

-- Apply the release gate to the existing 100% lane as well.
create or replace function private.prephub_credit_completed_at_handoff(p_lead uuid, p_entered timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select public.prephub_credit_journey_released(p_lead) and exists (
    select 1 from public.preparation_tasks t
    where t.lead_id = p_lead and t.task_key = 'credit' and t.completed and t.completed_at = p_entered
  ) and not exists (
    select 1 from public.preparation_tasks t
    where t.lead_id = p_lead and t.task_key <> 'credit' and t.completed and t.completed_at >= p_entered
  )
$$;

create function public.prephub_credit_journey_action(p_lead text,p_action text,p_date date,p_nonce uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  profile public.prephub_leads;
  target uuid;
  previous text;
  kind text:='path';
  choice text;
  paid text;
  title text;
  cents integer;
  deadline date;
  request jsonb;
begin
  select * into profile from public.prephub_leads where user_id=auth.uid() and lead_id=p_lead;
  if profile.id is null then raise exception 'Open your PREPHUB profile first'; end if;
  target:=public.prephub_credit_plan_target(profile.id,auth.uid());
  if target is null then raise exception 'Open your current PREPHUB assessment first'; end if;
  perform 1 from public.prephub_leads where id=target for update;
  if exists(select 1 from private.credit_journey_events where lead_id=target and nonce=p_nonce) then
    return '{"saved":true}'::jsonb;
  end if;
  select e.data->>'path' into previous from private.credit_journey_events e
    where e.lead_id=target and e.kind='path' order by e.occurred_at desc,e.id desc limit 1;

  if p_action in ('paid-self','paid-review','paid-full','paid-sweep') then
    choice:='paid';
    paid:=substring(p_action from 6);
    select titles.title,titles.cents into title,cents from (values
      ('self','Instant Prep Plan',4997),('review','Agent Review + Plan',9700),
      ('full','First-Time Homebuyer Credit Pathway',24900),('sweep','Credit Sweep + Tradeline Assessment',69900)
    ) titles(key,title,cents) where titles.key=paid;
    request:=jsonb_build_object('plan_key',paid,'title',title,'price_cents',cents,'payment_type','one_time',
      'payment_status','not_collected','status','follow_up_needed','call_type','human_closing_call','requested_at',now());
    update public.prephub_leads set credit_plan_request=request where id=target
      and (credit_plan_request->>'plan_key' is distinct from paid or credit_plan_request->>'status' is distinct from 'follow_up_needed');
  elsif p_action in ('outside-30','outside-60','outside-90','outside-other') then
    choice:='outside';
    deadline:=case p_action when 'outside-30' then current_date+30 when 'outside-60' then current_date+60
      when 'outside-90' then current_date+90 else p_date end;
    if deadline is null or deadline<=current_date then raise exception 'Choose a future check-back date'; end if;
    if previous='outside' then
      insert into private.credit_journey_events(lead_id,kind) values(target,'outside_delay');
    end if;
  elsif p_action='free' then
    choice:='free';
  elsif p_action in ('going-well','not-started') then
    if previous is distinct from 'paid' and not exists(select 1 from public.prephub_leads l
      where l.id=target and l.credit_plan_request->>'status'='follow_up_needed') then
      raise exception 'There is no active plan to update';
    end if;
    kind:=replace(p_action,'-','_');
  elsif p_action='disputes-sent' then
    kind:='disputes_sent';
  else
    raise exception 'This action is unavailable';
  end if;
  insert into private.credit_journey_events(lead_id,kind,data,nonce)
  values(target,kind,jsonb_strip_nulls(jsonb_build_object('path',choice,'previous',previous,'check_back',deadline,
    'plan',title,'action',p_action)),p_nonce);
  return jsonb_build_object('saved',true,'check_back',deadline);
end;
$$;
revoke all on function public.prephub_credit_journey_action(text,text,date,uuid) from public,anon;
grant execute on function public.prephub_credit_journey_action(text,text,date,uuid) to authenticated;
revoke all on function public.prephub_credit_journey_released(uuid) from public,anon,authenticated;
grant execute on function public.prephub_credit_journey_released(uuid) to service_role;

create function public.prephub_credit_journey_facts(p_lead uuid default null,p_after uuid default null)
returns setof jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',l.id,'created_at',l.created_at,'login_at',l.claimed_at,
    'paid_at',l.credit_plan_request->>'requested_at','chosen_plan',l.credit_plan_request->>'title',
    'state',l.nurture_state,'ready',l.nurture_track='dpa','submitted_at',app.submitted_at,
    'archived',l.archived_at is not null or l.deleted_at is not null or l.purging_at is not null,
    'credit_only',l.next_section='credit' and not exists(select 1 from public.preparation_tasks t
      where t.lead_id=l.id and not t.completed and t.task_key<>'credit'),
    'reports_at',reports.ready_at,'analysis_at',case when w.content#>>'{credit_review,reviewed_at}' ~ '^\d{4}-\d{2}-\d{2}T' then w.content#>>'{credit_review,reviewed_at}'
      when jsonb_typeof(w.content->'credit_review')='object' then w.updated_at::text end,
    'disputes_at',coalesce(events.disputes_at,case
      when w.content->>'disputes_sent' ~ '^\d{4}-\d{2}-\d{2}$' then w.updated_at end),'sms_stopped',coalesce(s.stopped,false),
    'events',coalesce(events.items,'[]'::jsonb)||coalesce(activity.items,'[]'::jsonb))
  from public.prephub_autopilot_snapshot l
  left join public.prephub_applications app on app.lead_id=l.id
  left join public.prephub_credit_workbooks w on w.lead_id=l.id
  left join private.prephub_sms_suppression s on s.phone=private.prephub_e164(l.phone)
  left join lateral (
    select case when count(*)=3 then max(b.first_upload) end ready_at from (
      select min(r.created_at) first_upload from public.prephub_credit_reports r
      where r.lead_id=l.id group by r.bureau
    ) b
  ) reports on true
  left join lateral (
    select jsonb_agg(to_jsonb(e) - 'nonce' order by e.occurred_at,e.id) items,
      max(e.occurred_at) filter(where e.kind='disputes_sent') disputes_at
    from private.credit_journey_events e where e.lead_id=l.id
  ) events on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('id',a.id,'kind','missed_call','occurred_at',a.executed_at)) items
    from public.daisy_crm_actions a
    where a.lead_id=l.id and a.kind='call' and a.executed_at>=now()-interval '1 day'
      and (a.result->>'outcome' in ('no_answer','busy','voicemail') or
        a.result->>'call_status' in ('no-answer','busy','voicemail'))
      and exists (select 1 from public.prephub_autopilot_jobs j where j.id=a.id and j.step_key like 'credit-journey:%')
  ) activity on true
  where (p_lead is null or l.id=p_lead) and (p_after is null or l.id>p_after)
    and public.prephub_credit_journey_released(l.id)
    and l.nurture_track='prephub'
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null and l.stop_reason is null
    and (l.next_section='credit' or events.items is not null)
  order by l.id limit 100
$$;

create function public.prephub_credit_journey_queue(p_lead uuid,p_jobs jsonb,p_context jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare added integer;
begin
  if not public.prephub_credit_journey_released(p_lead) then return 0; end if;
  insert into private.credit_journey_deliveries(lead_id,template_id,channel,event_key,due_at,expires_at,context)
  select p_lead,t.id,t.channel,j.key,j.due,j.expires,p_context
  from jsonb_to_recordset(p_jobs) j(id text,key text,due timestamptz,expires timestamptz)
  join public.prephub_credit_journey_templates t on t.id=j.id
  where t.channel in ('email','text','call') and t.row_code<>'Handoff'
    and (t.id not in ('c-day-3-email','c2-day-3-email') or not exists (
      select 1 from private.credit_journey_deliveries previous where previous.lead_id=p_lead
        and previous.event_key=j.key and previous.template_id in ('c-day-3-email','c2-day-3-email')
        and previous.status in ('working','accepted','uncertain'))) and t.day_label<>'100%'
    and t.id<>'o-any-day-text' and j.expires>now()
  on conflict do nothing;
  get diagnostics added=row_count;
  return added;
end;
$$;

create function public.prephub_credit_journey_test(p_run uuid,p_templates text[])
returns integer language plpgsql security definer set search_path='' as $$
declare chosen uuid;
declare added integer;
begin
  select l.id into chosen from public.prephub_leads l
  where lower(l.email)='drtglobal+prep1213@gmail.com' order by l.created_at desc,l.id limit 1;
  if chosen is null then raise exception 'The designated PREPHUB test lead does not exist'; end if;
  insert into private.credit_journey_deliveries(lead_id,template_id,channel,event_key,due_at,expires_at,test_run,context)
  select chosen,t.id,'email','test',now(),now()+interval '2 hours',p_run,
    '{"chosen_plan":"Credit Pathway","check_back_date":"March 16"}'
  from public.prephub_credit_journey_templates t where t.id=any(p_templates) and t.channel='email'
  on conflict do nothing;
  get diagnostics added=row_count;
  return added;
end;
$$;

create function public.prephub_credit_journey_claim()
returns setof jsonb language sql security definer set search_path='' as $$
  with due as (
    select j.id from private.credit_journey_deliveries j
    where j.status='queued' and j.due_at<=now() and j.expires_at>now()
      and (j.test_run is not null or public.prephub_credit_journey_released(j.lead_id))
    order by j.due_at,j.id limit 8 for update skip locked
  ), jobs as (
    update private.credit_journey_deliveries j set status='working',processed_at=now()
    from due where j.id=due.id returning j.*
  )
  select to_jsonb(j)||jsonb_build_object('email',l.email,'first_name',l.first_name,
    'assessment',l.assessment,'zip',l.zip,'state',l.nurture_state,'readiness_score',l.current_readiness_score)
  from jobs j join public.prephub_leads l on l.id=j.lead_id;
$$;

create function public.prephub_credit_journey_send_allowed(p_job uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from private.credit_journey_deliveries j
    join public.prephub_autopilot_snapshot l on l.id=j.lead_id
    join public.prephub_credit_journey_templates t on t.id=j.template_id
    where j.id=p_job and j.expires_at>now() and (
      j.test_run is not null and j.channel='email' and lower(l.email)='drtglobal+prep1213@gmail.com'
      or j.test_run is null and public.prephub_credit_journey_released(j.lead_id)
        and l.nurture_track='prephub' and l.current_readiness_score<100 and l.archived_at is null
        and l.deleted_at is null and l.purging_at is null and l.stop_reason is null
        and (not t.counted or (
          select count(*) from private.credit_journey_deliveries recent
          join public.prephub_credit_journey_templates rt on rt.id=recent.template_id
          where recent.lead_id=j.lead_id and rt.counted and recent.status in ('accepted','uncertain')
            and recent.test_run is null and recent.id<>j.id and recent.processed_at>now()-interval '7 days'
        )<3)
        and case j.channel
          when 'email' then public.prephub_audit_allowed_email(l.id)
          when 'text' then private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
          when 'call' then public.prephub_audit_can_call(l.id,private.prephub_e164(l.phone))
          else false end
    ));
$$;

create function public.prephub_credit_journey_bridge(p_job uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare j private.credit_journey_deliveries;
declare l public.prephub_autopilot_snapshot;
declare inserted uuid;
begin
  select * into j from private.credit_journey_deliveries where id=p_job and status='working' for update;
  if j.id is null or j.test_run is not null or not public.prephub_credit_journey_send_allowed(p_job) then return false; end if;
  select * into l from public.prephub_autopilot_snapshot where id=j.lead_id;
  if j.channel='text' then
    insert into private.prephub_sms_queue(id,lead_id,phone,event_key,kind,due_at,expires_at,context)
    values(j.id,j.lead_id,private.prephub_e164(l.phone),'credit-journey:'||j.id,'manual',now(),j.expires_at,
      jsonb_build_object('audit_guard',true,'credit_journey',true,'lead_id',j.lead_id))
    on conflict do nothing returning id into inserted;
  elsif j.channel='call' then
    insert into public.prephub_autopilot_jobs(id,lead_id,step_key,stage,channel,due_at,expires_at)
    values(j.id,j.lead_id,'credit-journey:'||j.id,
      case when greatest(l.claimed_at,l.last_seen_at,l.section_completed_at) is null then 'new' else 'engaged' end,
      'call',now(),j.expires_at)
    on conflict do nothing returning id into inserted;
  end if;
  return inserted is not null;
end;
$$;

create function public.prephub_credit_journey_job(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select to_jsonb(j)||jsonb_build_object('first_name',l.first_name,'email',l.email,
    'assessment',l.assessment,'zip',l.zip,'state',l.nurture_state,'readiness_score',l.current_readiness_score)
  from private.credit_journey_deliveries j join public.prephub_leads l on l.id=j.lead_id
  where j.id=p_id and j.status='working' and public.prephub_credit_journey_send_allowed(j.id)
$$;

create function public.prephub_credit_journey_finish(p_id uuid,p_status text,p_receipt text default null)
returns void language sql security definer set search_path='' as $$
  update private.credit_journey_deliveries set status=p_status,provider_id=p_receipt,processed_at=now()
  where id=p_id and status='working' and p_status in ('accepted','blocked','uncertain')
$$;

revoke all on function public.prephub_credit_journey_facts(uuid,uuid),
  public.prephub_credit_journey_queue(uuid,jsonb,jsonb),public.prephub_credit_journey_test(uuid,text[]),
  public.prephub_credit_journey_claim(),public.prephub_credit_journey_send_allowed(uuid),
  public.prephub_credit_journey_bridge(uuid),public.prephub_credit_journey_job(uuid),
  public.prephub_credit_journey_finish(uuid,text,text) from public,anon,authenticated;
grant execute on function public.prephub_credit_journey_facts(uuid,uuid),
  public.prephub_credit_journey_queue(uuid,jsonb,jsonb),public.prephub_credit_journey_test(uuid,text[]),
  public.prephub_credit_journey_claim(),public.prephub_credit_journey_send_allowed(uuid),
  public.prephub_credit_journey_bridge(uuid),public.prephub_credit_journey_job(uuid),
  public.prephub_credit_journey_finish(uuid,text,text) to service_role;

select cron.schedule('prephub-credit-journey','*/2 * * * *',$job$
  select net.http_post(
    url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-credit-journey',
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()),
    body:='{}'::jsonb
  )
  where exists(select 1 from private.credit_journey_release where enabled_at<=now())
    or exists(select 1 from private.credit_journey_deliveries where test_run is not null and status='queued' and expires_at>now());
$job$);

create function public.prephub_credit_journey_defer(p_job uuid)
returns void language sql security definer set search_path='' as $$
  update private.credit_journey_deliveries set status='queued',due_at=now()+interval '1 hour'
  where id=p_job and status='working' and channel='email'
$$;

create function public.prephub_credit_journey_booking(p_lead uuid,p_test boolean default false)
returns text language sql stable security definer set search_path='' as $$
  select 'https://www.dpahelpcenter.com/booking/#'||i.token from private.doug_booking_invites i
  join public.prephub_applications a on a.lead_id=i.lead_id and a.submitted_at is not null
  where i.lead_id=p_lead and (not p_test or exists(select 1 from public.prephub_leads l
    where l.id=p_lead and lower(l.email)='drtglobal+prep1213@gmail.com'))
$$;
revoke all on function public.prephub_credit_journey_defer(uuid),public.prephub_credit_journey_booking(uuid,boolean)
  from public,anon,authenticated;
grant execute on function public.prephub_credit_journey_defer(uuid),public.prephub_credit_journey_booking(uuid,boolean) to service_role;

create function public.manager_credit_journey_event(p_email text,p_kind text,p_nonce uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  if not exists(select 1 from public.manager_members where user_id=auth.uid() and active and role='owner') then
    raise exception 'Manager owner access required';
  end if;
  if p_kind not in ('partner_contact','plan_started','going_well','not_started','outside_delay',
      'analysis_question','needs_person','challenge_choice','returned','disputes_sent') then
    raise exception 'Unsupported Credit Journey event';
  end if;
  select l.id into target from public.prephub_autopilot_snapshot l where lower(l.email)=lower(trim(p_email))
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null and l.nurture_track='prephub'
    order by l.created_at desc,l.id limit 1;
  if target is null then raise exception 'Active PREPHUB lead not found'; end if;
  insert into private.credit_journey_events(lead_id,kind,nonce) values(target,p_kind,p_nonce) on conflict do nothing;
  return '{"saved":true}'::jsonb;
end;
$$;
revoke all on function public.manager_credit_journey_event(text,text,uuid) from public,anon;
grant execute on function public.manager_credit_journey_event(text,text,uuid) to authenticated;

create function private.prephub_credit_record_return()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if public.prephub_credit_journey_released(new.lead_id) and new.seen_at-old.seen_at>=interval '14 days'
    and not exists(select 1 from private.credit_journey_events where lead_id=new.lead_id and kind='returned'
      and occurred_at>=new.seen_at-interval '14 days') then
    insert into private.credit_journey_events(lead_id,kind,occurred_at) values(new.lead_id,'returned',new.seen_at);
  end if;
  return new;
end;
$$;
revoke all on function private.prephub_credit_record_return() from public,anon,authenticated;
create trigger credit_journey_return after update of seen_at on public.prephub_page_presence
for each row execute function private.prephub_credit_record_return();

create function public.prephub_credit_journey_stop_copy(p_phone text)
returns text language sql stable security definer set search_path='' as $$
  select t.body from public.prephub_credit_journey_templates t where t.id='o-any-day-text' and exists (
    select 1 from public.prephub_leads l where private.prephub_e164(l.phone)=p_phone
      and public.prephub_credit_journey_released(l.id)
      and exists(select 1 from private.credit_journey_deliveries d where d.lead_id=l.id and d.test_run is null and d.status='accepted')
  )
$$;
revoke all on function public.prephub_credit_journey_stop_copy(text) from public,anon,authenticated;
grant execute on function public.prephub_credit_journey_stop_copy(text) to service_role;

create or replace function public.prephub_credit_handoff(p_lead uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'first_name', coalesce(nullif(l.first_name,''),'Homebuyer'), 'readiness_score', l.current_readiness_score,
    'pending', private.prephub_credit_application_pending(l.id),
    'submitted', exists (select 1 from public.prephub_applications a
      where a.lead_id=l.id and a.submitted_at is not null),
    'ready_email', case
      when choice.path='outside' then 'b-100-email'
      when choice.path='free' then 'c-100-email'
      when choice.path='paid' or l.credit_plan_request->>'plan_key' in ('self','review','full','sweep') then 'a-100-email'
      when exists (select 1 from public.prephub_credit_workbooks w where w.lead_id=l.id) then 'c-100-email'
      else 'handoff-100-email'
    end
  )
  from public.prephub_autopilot_snapshot l
  left join lateral (select e.data->>'path' as path from private.credit_journey_events e
    where e.lead_id=l.id and e.kind='path' order by e.occurred_at desc,e.id desc limit 1) choice on true
  where l.id=p_lead and l.nurture_track='dpa' and l.current_readiness_score=100
    and private.prephub_credit_completed_at_handoff(l.id,l.dpa_entered_at)
$$;

create function public.prephub_credit_journey_sms_event(p_phone text,p_sid text,p_text text)
returns boolean language plpgsql security definer set search_path='' as $$
declare target uuid;
declare subtype text;
declare message text:=regexp_replace(lower(trim(p_text)),'[^a-z0-9 ]','','g');
begin
  select d.lead_id into target
  from private.credit_journey_deliveries d join public.prephub_leads l on l.id=d.lead_id
  where d.channel='text' and d.test_run is null and d.status='accepted'
    and d.processed_at>now()-interval '14 days'
    and private.prephub_e164(l.phone)=p_phone and public.prephub_credit_journey_released(l.id)
  order by d.processed_at desc limit 1;
  if target is null or p_sid !~ '^SM[0-9a-fA-F]{32}$' then return false; end if;
  subtype:=case
    when message ~ '^(how much (is|for)|do i (have to )?pay for|is|does it cost anything (for|to get)) (the |my )?(free )?(credit )?analysis( free)?$'
      then 'analysis_question'
    when message in ('person','human','can i talk to a person','i need a person') then 'needs_person'
    when message in ('going well','its going well','my plan is going well') then 'going_well'
    when message in ('havent started','i havent started','not started') then 'not_started'
    when message in ('i didnt choose a plan','i never chose a plan') then 'challenge_choice'
    when message in ('not yet','i need more time') and 'outside'=(
      select e.data->>'path' from private.credit_journey_events e where e.lead_id=target and e.kind='path'
      order by e.occurred_at desc,e.id desc limit 1
    ) then 'outside_delay'
  end;
  if subtype is null then return false; end if;
  insert into private.credit_journey_events(lead_id,kind,nonce)
  values(target,subtype,substring(p_sid from 3)::uuid) on conflict do nothing;
  return true;
end;
$$;
revoke all on function public.prephub_credit_journey_sms_event(text,text,text) from public,anon,authenticated;
grant execute on function public.prephub_credit_journey_sms_event(text,text,text) to service_role;
