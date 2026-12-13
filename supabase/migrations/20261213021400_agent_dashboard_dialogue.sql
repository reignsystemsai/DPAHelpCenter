create table private.doug_agent_task_events (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references private.doug_worker_tickets(id),
  state text not null,
  detail text,
  happened_at timestamptz not null default clock_timestamp()
);
create index doug_agent_task_events_ticket on private.doug_agent_task_events(ticket_id, id desc);
alter table private.doug_agent_task_events enable row level security;

create function private.doug_capture_agent_task_event()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into private.doug_agent_task_events(ticket_id,state,detail) values (new.id,new.state,new.progress);
  elsif (old.state,old.progress) is distinct from (new.state,new.progress) then
    insert into private.doug_agent_task_events(ticket_id,state,detail) values (new.id,new.state,new.progress);
  end if;
  return null;
end;
$$;
create trigger doug_capture_agent_task_event
after insert or update of state, progress on private.doug_worker_tickets
for each row execute function private.doug_capture_agent_task_event();

create table private.doug_agent_dialogue (
  ticket_id uuid primary key references private.doug_worker_tickets(id),
  message_id uuid not null unique,
  agent_id text not null,
  sent_at timestamptz not null,
  reply text,
  replied_at timestamptz,
  reply_lease_until timestamptz
);
create index doug_agent_dialogue_agent on private.doug_agent_dialogue(agent_id,sent_at desc);
alter table private.doug_agent_dialogue enable row level security;

create table private.doug_agent_site_deliveries (
  slot smallint primary key,
  request_id bigint not null unique,
  requested_at timestamptz not null default now(),
  processed boolean not null default false
);
alter table private.doug_agent_site_deliveries enable row level security;

create function private.doug_ingest_agent_instructions()
returns void language plpgsql set search_path = ''
as $$
declare item record; instruction jsonb; skill record; message_id uuid; ticket_id uuid;
begin
  if not pg_try_advisory_xact_lock(hashtext('lifestyle-agents-outbox')) then return; end if;
  for item in
    select d.request_id, r.status_code, r.content from private.doug_agent_site_deliveries d
      join net._http_response r on r.id = d.request_id
      where not d.processed order by d.request_id limit 15
  loop
    if item.status_code = 200 and jsonb_typeof(item.content::jsonb->'outbox') = 'array' then
      for instruction in select value from jsonb_array_elements(item.content::jsonb->'outbox') limit 20
      loop
        if coalesce(instruction->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
          or coalesce(char_length(btrim(instruction->>'message')),0) not between 1 and 2000 then continue; end if;
        select * into skill from private.doug_agent_skill_sheets where agent_id = instruction->>'agent_id';
        if not found then continue; end if;
        message_id := (instruction->>'id')::uuid;
        insert into private.doug_worker_tickets(source,source_event,lane,request,route_category,assigned_agent,route_reason)
        values ('lifestyle','agents:'||message_id,coalesce(skill.worker_lane,'gate'),btrim(instruction->>'message'),
          coalesce(skill.route_category,'review'),skill.agent_id,'Doug sent this instruction directly to the agent.')
        on conflict (source,source_event) do nothing;
        select id into strict ticket_id from private.doug_worker_tickets
        where source = 'lifestyle' and source_event = 'agents:' || message_id;
        insert into private.doug_agent_dialogue(ticket_id,message_id,agent_id,sent_at)
        values (ticket_id,message_id,skill.agent_id,coalesce((instruction->>'created_at')::timestamptz,now()))
        on conflict do nothing;
      end loop;
    end if;
    update private.doug_agent_site_deliveries set processed = true where request_id = item.request_id;
  end loop;
end;
$$;

create function private.doug_agent_dashboard_rows()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_agg(a || jsonb_build_object(
    'task',coalesce(a->>'task',current_ticket.request),
    'active',coalesce((a->>'active')::boolean,false) or
      coalesce(current_ticket.state in ('queued','running','awaiting_approval','blocked'),false),
    'started_at',coalesce(lifecycle.started_at,runner.ran_at,
      case when a->>'started_at' is not null then (a->>'started_at')::timestamptz end),
    'in_progress_at',coalesce(lifecycle.in_progress_at,runner.ran_at,
      case when a->>'status' = 'working' and a->>'started_at' is not null then (a->>'started_at')::timestamptz end),
    'blocked_at',coalesce(lifecycle.blocked_at,
      case when current_ticket.state in ('blocked','failed','declined') then current_ticket.updated_at end),
    'blocked_reason',coalesce(lifecycle.blocked_reason,
      case when current_ticket.state in ('blocked','failed','declined') then nullif(current_ticket.progress,'') end),
    'completed_at',coalesce(lifecycle.completed_at,
      case when current_ticket.state = 'completed' then current_ticket.updated_at end),
    'recent_reports',coalesce(reports.items,'[]'::jsonb),
    'conversation',coalesce(conversation.items,'[]'::jsonb)
  ) order by roster.ordinality)
  from jsonb_array_elements(private.lifestyle_agents_skill_roster()) with ordinality as roster(a,ordinality)
  left join lateral (
    select t.* from private.doug_worker_tickets t
    where (t.assigned_agent = a->>'id' or (t.assigned_agent is null and t.lane = a->>'id')
      or (a->>'id' = 'helix' and t.source_event like 'helix:%')
      or (a->>'id' = 'render-agent' and exists (
        select 1 from private.doug_worker_runs run where run.ticket_id = t.id and run.mode = 'launcher')))
      and (t.request = a->>'task' or t.request = a->>'assignment_task' or t.source_event like 'agents:%'
        or t.state = 'completed')
    order by case when t.request = a->>'task' then 0 when t.request = a->>'assignment_task' then 1 else 2 end,
      t.updated_at desc limit 1
  ) current_ticket on true
  left join lateral (
    select min(happened_at) filter(where state='running') started_at,
      max(happened_at) filter(where state='running') in_progress_at,
      max(happened_at) filter(where state in ('blocked','failed','declined')) blocked_at,
      max(happened_at) filter(where state='completed') completed_at,
      (array_agg(nullif(detail,'') order by id desc) filter(where state in ('blocked','failed','declined')))[1] blocked_reason
    from private.doug_agent_task_events where ticket_id = current_ticket.id
  ) lifecycle on true
  left join lateral (
    select ran_at from private.doug_worker_runs where ticket_id = current_ticket.id order by ran_at desc limit 1
  ) runner on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('at',at,'text',detail) order by at desc) items
    from (
      select happened_at as at, detail from private.doug_agent_task_events
      where ticket_id = current_ticket.id and nullif(detail,'') is not null
      union
      select reported_at,last_report from private.doug_agent_reports
      where agent_id = a->>'id' and nullif(last_report,'') is not null
      order by at desc limit 5
    ) recent
  ) reports on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('id',id,'role',role,'at',at,'text',body) order by at,id) items
    from (
      select d.message_id::text as id,'owner' as role,d.sent_at as at,t.request as body
      from private.doug_agent_dialogue d join private.doug_worker_tickets t on t.id=d.ticket_id where d.agent_id=a->>'id'
      union all
      select d.message_id||':reply','agent',d.replied_at,d.reply
      from private.doug_agent_dialogue d where d.agent_id=a->>'id' and d.reply is not null
      union all
      select e.id||':update','queue',e.happened_at,e.detail
      from private.doug_agent_dialogue d join private.doug_agent_task_events e on e.ticket_id=d.ticket_id
      where d.agent_id=a->>'id' and nullif(e.detail,'') is not null
      order by at desc limit 20
    ) thread
  ) conversation on true;
$$;

create function public.doug_agent_dialogue_claim(p_key text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare conversation private.doug_agent_dialogue;
begin
  if p_key is null or not exists (select from vault.decrypted_secrets
    where name = 'lifestyle_agents_status_push' and decrypted_secret = p_key) then return null; end if;
  select * into conversation from private.doug_agent_dialogue
    where reply is null and (reply_lease_until is null or reply_lease_until < now())
    order by sent_at for update skip locked limit 1;
  if not found then return null; end if;
  update private.doug_agent_dialogue set reply_lease_until=now()+interval '2 minutes' where ticket_id=conversation.ticket_id;
  return (
    select jsonb_build_object('id',t.id,'request',t.request,'state',t.state,'progress',t.progress,
      'agent',conversation.agent_id,'title',s.title,'skills',s.skills,
      'history',coalesce((
        select jsonb_agg(jsonb_build_object('message', h.request,'reply',h.reply) order by h.sent_at)
        from (select prev.request,d.reply,d.sent_at from private.doug_agent_dialogue d
          join private.doug_worker_tickets prev on prev.id=d.ticket_id
          where d.agent_id=conversation.agent_id and d.sent_at < conversation.sent_at and d.reply is not null
          order by d.sent_at desc limit 5) h
      ), '[]'::jsonb))
    from private.doug_worker_tickets t join private.doug_agent_skill_sheets s on s.agent_id=conversation.agent_id
    where t.id=conversation.ticket_id
  );
end;
$$;

create function public.doug_agent_dialogue_store(p_key text,p_id uuid,p_reply text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if p_key is null or not exists (select from vault.decrypted_secrets
    where name = 'lifestyle_agents_status_push' and decrypted_secret = p_key) then return false; end if;
  if coalesce(char_length(btrim(p_reply)),0) not between 1 and 2500 then return false; end if;
  update private.doug_agent_dialogue set reply=btrim(p_reply),replied_at=clock_timestamp(),reply_lease_until=null
  where ticket_id=p_id and reply is null and reply_lease_until>now();
  return found;
end;
$$;
revoke all on function public.doug_agent_dialogue_claim(text), public.doug_agent_dialogue_store(text,uuid,text)
from public, anon, authenticated;
grant execute on function public.doug_agent_dialogue_claim(text), public.doug_agent_dialogue_store(text,uuid,text)
to service_role;
CREATE OR REPLACE FUNCTION public.doug_render_agent_claim(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t private.doug_worker_tickets; r bigint;
begin
 if not private.doug_render_agent_key_ok(p_key) then return null; end if;
 if not pg_try_advisory_xact_lock(hashtext('doug-worker-scheduled-tick')) then return jsonb_build_object('status','busy'); end if;
 if not exists(select 1 from private.doug_worker_launcher_settings where singleton and enabled) then
   return jsonb_build_object('status','off');
 end if;
 update private.doug_worker_runs set result='blocked' where mode='launcher' and result='running'
   and ticket_id in (select id from private.doug_worker_tickets where state='running' and lease_until<=now());
 update private.doug_worker_tickets
   set state='blocked',progress='The runtime stopped before verifying completion.',lease=null,lease_until=null,updated_at=now()
   where state='running' and lease_until<=now();
 update private.doug_worker_tickets x
   set state=case when a.decision='NO' then 'declined' else 'blocked' end,
       progress=case when a.decision='NO' then 'Owner declined in #319.' else 'The decision expired.' end,updated_at=now()
 from private.doug_approvals a
 where x.state='awaiting_approval' and x.approval_id=a.id
   and (a.decision='NO' or a.decision is null and a.expires_at<=now());
 select x.* into t
 from private.doug_worker_tickets x
 where (x.source_event not like 'agents:%' or x.assigned_agent = 'render-agent')
 and (x.state='queued' or (x.state='awaiting_approval' and exists(
   select 1 from private.doug_approvals a join private.doug_approval_continuations c on c.approval_id=a.id
   where a.id=x.approval_id and a.decision='YES' and c.completed_at is null
     and a.worker='launcher-'||x.lane and a.task_key=x.id::text)))
 order by x.created_at,x.id limit 1 for update skip locked;
 if not found then
   insert into private.doug_worker_runs(mode,result) values('launcher','idle') returning id into r;
   return jsonb_build_object('status','idle','run_id',r);
 end if;
 update private.doug_worker_tickets set state='running',attempts=attempts+1,
   lease=gen_random_uuid(),lease_until=now()+interval '10 minutes',updated_at=now() where id=t.id returning * into t;
 insert into private.doug_worker_runs(mode,ticket_id,result) values('launcher',t.id,'running') returning id into r;
 return jsonb_build_object('status','claimed','run_id',r,'id',t.id,'lease',t.lease,
   'request',t.request,'resumed',t.approval_id is not null,
   'operation',case when t.approval_id is not null then coalesce(t.agent_operation,'refresh_pilot_summary') end);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.doug_worker_ticket_claim(p_lane text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ticket private.doug_worker_tickets; continuation text;
begin
  if (select enabled from private.doug_worker_launcher_settings) is not true then return null; end if;
  -- One active job per worker lane. The row and advisory locks are held only for this transaction.
  if not pg_try_advisory_xact_lock(hashtext('doug-worker-launcher:' || p_lane)) then return null; end if;
  if exists (select 1 from private.doug_worker_tickets
      where lane = p_lane and state = 'running' and lease_until > now()) then return null; end if;

  update private.doug_worker_tickets set state = 'failed', progress = 'Worker stopped responding twice.',
    lease = null, lease_until = null, updated_at = now()
    where lane = p_lane and state = 'running' and lease_until <= now() and attempts >= 2;

  update private.doug_worker_tickets t set state = case when a.decision = 'NO' then 'declined' else 'blocked' end,
    progress = case when a.decision = 'NO' then 'Owner declined.' else 'Approval expired.' end, updated_at = now()
    from private.doug_approvals a where t.lane = p_lane and t.state = 'awaiting_approval' and t.approval_id = a.id
      and (a.decision = 'NO' or (a.decision is null and a.expires_at <= now()));

  select t.* into ticket
    from private.doug_worker_tickets t
    where t.lane = p_lane and t.source_event not like 'agents:%' and (
      t.state = 'queued' or (t.state = 'running' and t.lease_until <= now()) or
      (t.state = 'awaiting_approval' and exists (
        select 1 from private.doug_approval_continuations c
        join private.doug_approvals a on a.id = c.approval_id
        where c.approval_id = t.approval_id and c.completed_at is null and (c.lease_until is null or c.lease_until <= now())
          and a.decision = 'YES' and a.worker = 'launcher-' || p_lane and a.task_key = t.id::text
      )))
    order by t.created_at limit 1 for update skip locked;
  if ticket.id is null then return null; end if;

  if ticket.state = 'awaiting_approval' then
    update private.doug_approval_continuations set claimed_at = now(), completed_at = now(), outcome = 'completed'
      where approval_id = ticket.approval_id and completed_at is null and (lease_until is null or lease_until <= now());
    if not found then return null; end if;
  end if;
  if ticket.approval_id is not null then continuation := 'doug-approval:' || ticket.approval_id || ':continue'; end if;

  update private.doug_worker_tickets set state = 'running', lease = gen_random_uuid(),
    lease_until = now() + interval '15 minutes', updated_at = now(),
    attempts = case when ticket.state = 'awaiting_approval' then 1 else attempts + 1 end
    where id = ticket.id returning * into ticket;
  return jsonb_build_object('id', ticket.id, 'request', ticket.request, 'lane', ticket.lane,
    'event_key', 'launcher:' || ticket.id, 'approval_event_key', continuation, 'progress', ticket.progress,
    'lease', ticket.lease, 'lease_until', ticket.lease_until);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.doug_worker_scheduled_tick(p_key text, p_mode text, p_dispatch boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 ticket private.doug_worker_tickets;
 result text:='idle';
 run_id bigint;
 reviewed integer:=0;
 pending record;
 claimed jsonb:=null;
 approval uuid;
begin
 if p_mode='launcher' then
   if not coalesce(p_key ~ '^[A-Za-z0-9_-]{43}$' and exists(
      select 1 from vault.decrypted_secrets where name='doug_worker_render_key' and decrypted_secret=p_key),false)
     then return null; end if;
 elsif p_mode is null or p_mode not in ('pilot','scheduled') or not private.doug_worker_cron_key_ok(p_key) then
   return null;
 end if;
 if not pg_try_advisory_xact_lock(hashtext('doug-worker-scheduled-tick')) then return jsonb_build_object('status','busy'); end if;

 if p_mode='pilot' then
   select * into ticket from private.doug_worker_tickets where source_event='supabase-launcher-pilot-329' and state='queued'
     for update skip locked;
   if ticket.id is null then return jsonb_build_object('status','pilot_already_ran'); end if;
 elsif (select enabled from private.doug_worker_launcher_settings where singleton) is not true then
   return jsonb_build_object('status','off');
 elsif p_mode='launcher' then
   update private.doug_worker_tickets t
      set state=case when a.decision='NO' then 'declined' else 'blocked' end,
          progress=case when a.decision='NO' then 'Owner declined.' else 'Approval expired.' end,updated_at=now()
     from private.doug_approvals a where t.state='awaiting_approval' and t.approval_id=a.id
     and (a.decision='NO' or (a.decision is null and a.expires_at<=now()));
   select t.* into ticket from private.doug_worker_tickets t
   where t.source_event not like 'agents:%' and (t.state='queued' or (t.state='running' and t.lease_until<=now()) or
     (t.state='awaiting_approval' and exists(select from private.doug_approvals a join private.doug_approval_continuations c
       on c.approval_id=a.id where a.id=t.approval_id and a.decision='YES' and c.completed_at is null
       and (c.lease_until is null or c.lease_until<=now()))))
   order by t.created_at,t.id limit 1 for update skip locked;
 end if;

 if ticket.id is not null then
   update private.doug_worker_tickets set state='running',attempts=attempts+1,lease=gen_random_uuid(),
      lease_until=now()+interval '10 minutes',updated_at=now() where id=ticket.id;
   begin
     if ticket.source_event='supabase-launcher-pilot-329' then
       if (select count(*) from private.prephub_instagram_pilot_contacts where contact_id in ('391446899','1410084545'))<>2
           or to_regprocedure('public.doug_approval_create(text,text,text,text,text)') is null then
         raise exception 'Pilot scope or approvals unavailable';
       end if;
       perform count(*) from private.doug_instagram_pilot();
       result:='completed';
       update private.doug_worker_tickets set evidence='Verified two pilot IDs, read live PREPHUB eligibility, and confirmed #319. No contact messages.',
          progress='Read-only pilot verified.' where id=ticket.id;
     elsif lower(ticket.request)='refresh pilot prephub crm summary' then
       if ticket.approval_id is null then
         approval:=(public.doug_approval_create('launcher-'||ticket.lane,ticket.id::text,'release_business_feature',
           'Refresh the private PREPHUB summaries for the two Instagram pilot contacts?','routine')->>'id')::uuid;
         update private.doug_worker_tickets set approval_id=approval,progress='Waiting for the owner in #319.' where id=ticket.id;
         result:='awaiting_approval';
       else
         perform private.prephub_refresh_instagram_pilot_summaries();
         update private.doug_approval_continuations set claimed_at=now(),completed_at=now(),outcome='completed'
           where approval_id=ticket.approval_id and completed_at is null;
         update private.doug_worker_tickets set evidence='Pilot-only PREPHUB summary function completed. No contact messages.' where id=ticket.id;
         result:='completed';
       end if;
     else
       result:='blocked';
       update private.doug_worker_tickets set progress='No registered Supabase handler for this ticket.' where id=ticket.id;
     end if;
   exception when others then
     result:='blocked';
     update private.doug_worker_tickets set progress='Registered handler failed ('||sqlstate||').' where id=ticket.id;
   end;
   update private.doug_worker_tickets set state=result,lease=null,lease_until=null,updated_at=now() where id=ticket.id;
 end if;

 if p_mode='scheduled' then
   update private.doug_instagram_nudge_queue set state='uncertain',updated_at=now()
   where state='sending' and updated_at<now()-interval '10 minutes';

   insert into private.doug_instagram_nudge_queue(event_key,contact_id,kind,due_at)
   select 'score:'||p.contact_id||':'||extract(epoch from p.last_link)::bigint,p.contact_id,'score',p.last_link+interval '1 minute'
   from private.doug_instagram_pilot() p where p.last_link is not null and not p.has_reported_score
      and p.last_link<=now()-interval '1 minute' and p.last_link>=now()-interval '2 days'
      and (p.score is null or p.score=0)
   union all
   select 'registered:'||reg.id,p.contact_id,'registered',coalesce(
     nullif(to_jsonb(reg)->>'registered_at','')::timestamptz,nullif(to_jsonb(reg)->>'created_at','')::timestamptz)+interval '1 minute'
   from private.doug_instagram_pilot() p join public.webinar_registrations reg on reg.lead_id=p.lead_id
   where coalesce(nullif(to_jsonb(reg)->>'registered_at','')::timestamptz,
     nullif(to_jsonb(reg)->>'created_at','')::timestamptz) between now()-interval '2 days' and now()-interval '1 minute'
   union all
   select 'check-in:'||j.id,p.contact_id,'check-in',j.due_at
   from private.doug_instagram_pilot() p join public.prephub_followup_jobs j on j.lead_id=p.lead_id
   where j.evidence->>'contact_id'=p.contact_id and j.step_key like 'dot-follow-up:%' and j.status='pending'
     and not coalesce(j.admin_paused,false)
     and j.due_at between now()-interval '2 days' and now()
   on conflict(event_key) do nothing;

   update private.doug_instagram_nudge_queue q set state=case when a.decision='YES' then 'manual_review' else 'declined' end,updated_at=now()
     from private.doug_approvals a where q.approval_id=a.id and q.state='review' and (a.decision is not null or a.expires_at<=now());
   update private.doug_approval_continuations c set claimed_at=now(),completed_at=now(),outcome='completed'
     from private.doug_instagram_nudge_queue q where q.approval_id=c.approval_id and q.state='manual_review' and c.completed_at is null;

   for pending in select q.event_key,q.contact_id,q.kind,c.ig_username
       from private.doug_instagram_nudge_queue q
       join private.doug_instagram_pilot() p on p.contact_id=q.contact_id
       join private.prephub_instagram_pilot_contacts c on c.contact_id=p.contact_id
       where q.state='pending' and q.due_at<=now()
         and (p.last_inbound is null or p.last_inbound+interval '24 hours'<=now())
       order by q.due_at limit 6
   loop
     approval:=(public.doug_approval_create('instagram-pilot',pending.event_key,'release_business_feature',
       format('Review the %s follow-up for @%s manually? The 24-hour DM window has closed.',pending.kind,pending.ig_username),
       'routine')->>'id')::uuid;
     update private.doug_instagram_nudge_queue set approval_id=approval,state='review',updated_at=now()
       where event_key=pending.event_key;
     reviewed:=reviewed+1;
   end loop;

   if p_dispatch is true then
     select q.event_key,q.contact_id,q.kind,p.last_inbound+interval '24 hours' as expires into pending
     from private.doug_instagram_nudge_queue q join private.doug_instagram_pilot() p on p.contact_id=q.contact_id
     where q.state='pending' and q.due_at<=now() and p.last_inbound<=now()
       and p.last_inbound+interval '24 hours'>now()+interval '1 minute'
       and (q.kind<>'score' or not p.has_reported_score and (p.score is null or p.score=0))
       and not exists(select from private.doug_instagram_nudge_queue prior where prior.contact_id=q.contact_id
         and prior.state in ('sending','sent','uncertain') and prior.updated_at>now()-interval '24 hours')
     order by q.due_at,q.event_key limit 1 for update of q skip locked;
     if found then
       update private.doug_instagram_nudge_queue set state='sending',updated_at=now() where event_key=pending.event_key;
       claimed:=to_jsonb(pending);
     end if;
   end if;
 end if;

 insert into private.doug_worker_runs(mode,ticket_id,result,nudges_reviewed,dispatch_configured)
 values(p_mode,ticket.id,result,reviewed,coalesce(p_dispatch,false)) returning id into run_id;
 return jsonb_build_object('status',result,'run_id',run_id,'ticket_id',ticket.id,'reviews',reviewed,'nudge',claimed);
end;
$function$
;
CREATE OR REPLACE FUNCTION private.lifestyle_agents_publish()
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare request_id bigint;
begin
  perform private.doug_ingest_agent_instructions();
  with reports as (
    select jsonb_agg(a || jsonb_build_object(
      'last_moved_at', coalesce(a->>'reported_at', a->>'started_at'),
      'status_line', case a->>'status'
        when 'waiting_on_doug' then 'I’m waiting on Doug before I can continue.'
        when 'working' then 'I’m working on this now.'
        when 'blocked' then case when (a->>'active')::boolean then 'I’m blocked on this assignment.' else 'I don’t have an active assignment or a current status report.' end
        else case
          when a->>'id' = 'mr-auditor' then 'Nothing to audit right now.'
          when (a->>'active')::boolean then 'I have an assignment and am waiting for a worker to start.'
          else 'I’m available for an assignment.'
        end
      end,
      'audits_today', case when a->>'id' = 'mr-auditor' then (
        select count(*) from private.doug_agent_completion_audits
        where completed_at >= date_trunc('day', now(), 'America/New_York')
      ) end
    ) order by ordinality) as agents
    from jsonb_array_elements(private.doug_agent_dashboard_rows()) with ordinality as data(a, ordinality)
  )
  select net.http_post(
    url := 'https://lifestylesix.com/api/internal/agents-status',
    headers := jsonb_build_object('Authorization','Bearer ' || key.decrypted_secret,'Content-Type','application/json'),
    body := jsonb_build_object('agents', reports.agents, 'source_time', floor(extract(epoch from clock_timestamp())*1000)::bigint,
      'agent_ack', coalesce((select jsonb_agg(message_id) from (select message_id from private.doug_agent_dialogue order by sent_at desc limit 500) accepted),'[]'::jsonb)),
    timeout_milliseconds := 15000
  )
  into request_id
  from vault.decrypted_secrets key cross join reports where key.name='lifestyle_agents_status_push';
  if request_id is not null then
    insert into private.doug_agent_site_deliveries (slot,request_id)
    values ((request_id % 60)::smallint,request_id)
    on conflict (slot) do update set request_id = excluded.request_id,requested_at=now(),processed=false;
  end if;
  if exists (select 1 from private.doug_agent_dialogue where reply is null and (reply_lease_until is null or reply_lease_until < now())) then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/lifestyle-agent-dialogue',
      headers := jsonb_build_object('x-agents-publisher',decrypted_secret,'Content-Type','application/json'),
      body := '{}'::jsonb, timeout_milliseconds := 55000)
    from vault.decrypted_secrets where name = 'lifestyle_agents_status_push';
  end if;
  return request_id;
end;
$function$
;

