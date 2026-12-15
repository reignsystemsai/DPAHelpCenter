create table private.doug_render_watch_resources (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('service','workflow')),
  state text not null check (state in ('available','suspended','missing')),
  plan text,
  provider_updated_at timestamptz,
  missing_since timestamptz
);
create table private.doug_render_watch_incidents (
  id uuid primary key default gen_random_uuid(),
  resource_id text not null references private.doug_render_watch_resources(id),
  kind text not null check (kind in ('suspended','missing','plan_changed')),
  plan text,
  approval_id uuid unique references private.doug_approvals(id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  lease uuid,
  lease_until timestamptz,
  attempts integer not null default 0
);
alter table private.doug_render_watch_resources enable row level security;
alter table private.doug_render_watch_incidents enable row level security;
revoke all on private.doug_render_watch_resources, private.doug_render_watch_incidents from public, anon, authenticated, service_role;

create function private.doug_render_watch_incident(p_id text, p_kind text, p_detail text)
returns void language plpgsql set search_path = '' as $incident$
declare
  resource private.doug_render_watch_resources;
  incident uuid;
  approval uuid;
  message text;
begin
  select * into strict resource from private.doug_render_watch_resources where id=p_id;
  if exists (select from private.doug_render_watch_incidents
    where resource_id=p_id and kind=p_kind and resolved_at is null) then return; end if;
  message := case p_kind
    when 'suspended' then left(resource.name,54) || ' was switched off. Turn it back on?'
    when 'missing' then left(resource.name,54) || ' is missing from Render. Flag for recovery review?'
    else left(resource.name,54) || ' changed plan. Flag for review?' end;
  insert into private.doug_render_watch_incidents(resource_id,kind,plan)
  values(p_id,p_kind,resource.plan) returning id into incident;
  approval := (public.doug_approval_create('render-watch',incident::text,'release_business_feature',message,'critical')->>'id')::uuid;
  update private.doug_render_watch_incidents set approval_id=approval where id=incident;
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
  values('render-watch:' || incident,'approval_needed','Render Watch',left(message || ' ' || p_detail,240),
    'Review the associated YES or NO approval.', 'logged');
end;
$incident$;
revoke all on function private.doug_render_watch_incident(text,text,text) from public, anon, authenticated, service_role;

create function public.doug_render_watch(p_key text,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $watch$
declare
  item record;
  prior private.doug_render_watch_resources;
  incident private.doug_render_watch_incidents;
  agent text := p_data->>'agent';
  caller_id text;
  event jsonb;
  finish_outcome text := p_data->>'outcome';
  affected integer := 0;
begin
  if not coalesce(private.doug_render_agent_key_ok(p_key),false) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('doug-render-watch',0));
  caller_id := case agent when 'helix' then 'srv-dcf0e9l6e07s73b4e9i0' when 'reign' then 'srv-dcf2jat6e07s73bbh7i0' end;

  if p_action='render_watch_observe' then
    if caller_id is null or coalesce(p_data->>'kind','') not in ('service','workflow')
       or coalesce(jsonb_typeof(p_data->'resources'),'')<>'array'
       or jsonb_array_length(p_data->'resources')>150 then return null; end if;
    -- Keep the latest verified snapshot. One transaction serializes reports from both monitors.
    for item in
      select * from jsonb_to_recordset(p_data->'resources') as r(
        id text,name text,kind text,state text,plan text,updated_at timestamptz,protected boolean)
      where r.id ~ '^(srv|crn|wfl)-[a-z0-9]+$' and r.kind=p_data->>'kind'
        and r.state in ('available','suspended') and length(r.name) between 1 and 100
    loop
      select * into prior from private.doug_render_watch_resources where id=item.id;
      if prior.id is null and not coalesce(item.protected,false) then continue; end if;
      if prior.provider_updated_at>item.updated_at then continue; end if;
      insert into private.doug_render_watch_resources(id,name,kind,state,plan,provider_updated_at)
      values(item.id,regexp_replace(item.name,'[[:cntrl:]]',' ','g'),item.kind,item.state,item.plan,item.updated_at)
      on conflict(id) do update set name=excluded.name,state=excluded.state,plan=excluded.plan,
        provider_updated_at=excluded.provider_updated_at,missing_since=null;
      affected := affected + 1;
      if item.state='suspended' and prior.state is distinct from 'suspended' then
        perform private.doug_render_watch_incident(item.id,'suspended','');
      end if;
      if prior.plan is not null and item.plan is not null and prior.plan<>item.plan then
        perform private.doug_render_watch_incident(item.id,'plan_changed','Previous plan: ' || prior.plan || '. New plan: ' || item.plan || '.');
      elsif prior.id is not null and prior.provider_updated_at<item.updated_at and prior.state=item.state then
        insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
        values('render-watch:config:' || item.id || ':' || date_part('epoch',item.updated_at), 'daily_status','Render Watch',
          left(item.name || ' configuration changed in Render.',240), 'See Render for the current settings.', 'logged') on conflict do nothing;
      end if;
    end loop;

    -- A second successful inventory, at least one poll later, confirms disappearance.
    if jsonb_array_length(p_data->'resources')>0 then
      for prior in
        update private.doug_render_watch_resources r set missing_since=coalesce(r.missing_since,now()),
          state=case when r.missing_since<=now()-interval '110 seconds' then 'missing' else r.state end
        where r.kind=p_data->>'kind' and r.state<>'missing' and not exists (
          select from jsonb_array_elements(p_data->'resources') row where row->>'id'=r.id
        ) returning *
      loop
        if prior.state='missing' then perform private.doug_render_watch_incident(prior.id,'missing','The original ID can no longer be found.'); end if;
      end loop;
    end if;
    return jsonb_build_object('status','observed','count',affected);
  end if;

  if p_action='render_watch_events' then
    if coalesce(jsonb_typeof(p_data->'events'),'')<>'array' or jsonb_array_length(p_data->'events')>40 then return null; end if;
    for event in select * from jsonb_array_elements(p_data->'events') loop
      select * into prior from private.doug_render_watch_resources where id=event->>'resource_id';
      if prior.id is null or coalesce(event->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$'
         or coalesce(event->>'type','') !~ '^[a-zA-Z0-9_-]{1,80}$' then continue; end if;
      insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
      values('render-watch:event:' || prior.id || ':' || (event->>'id'), 'daily_status','Render Watch',
        left(prior.name || ': ' || replace(event->>'type','_',' ') || '.',240), 'See Render for event details.', 'logged') on conflict do nothing;
    end loop;
    return jsonb_build_object('status','logged');
  end if;

  if p_action='render_watch_claim' then
    if caller_id is null then return null; end if;
    for item in
      select i.id,i.approval_id,i.resource_id,i.kind,a.decision from private.doug_render_watch_incidents i
      join private.doug_approvals a on a.id=i.approval_id
      where i.resolved_at is null and (a.decision='NO' or (a.decision is null and a.expires_at<=now())
        or (a.decision='YES' and i.kind<>'suspended')) for update of i skip locked
    loop
      update private.doug_render_watch_incidents set resolved_at=now() where id=item.id;
      update private.doug_approval_continuations set completed_at=now(),outcome='blocked'
      where approval_id=item.approval_id and completed_at is null;
      if item.decision='YES' then
        insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
        values('render-watch:review:' || item.id,'blocked','Render Watch', 'Doug approved a review for ' || item.resource_id || '.',
          'Review the Render timeline. This approval does not authorize creating a replacement or changing billing.', 'logged') on conflict do nothing;
      end if;
    end loop;
    select i.* into incident from private.doug_render_watch_incidents i
    join private.doug_approvals a on a.id=i.approval_id
    where a.decision='YES' and i.kind='suspended' and i.resolved_at is null
      and (i.lease_until is null or i.lease_until<=now()) and i.resource_id<>caller_id
    order by i.created_at,i.id limit 1 for update of i skip locked;
    if not found then return jsonb_build_object('status','idle'); end if;
    update private.doug_render_watch_incidents set lease=gen_random_uuid(),lease_until=now()+interval '90 seconds',attempts=attempts+1
    where id=incident.id returning * into incident;
    return jsonb_build_object('status','claimed','incident_id',incident.id,'resource_id',incident.resource_id,
      'lease',incident.lease,'plan',incident.plan);
  end if;

  if p_action='render_watch_finish' then
    if coalesce(finish_outcome,'') not in ('resume_requested','already_running','blocked','retry')
       or coalesce(p_data->>'incident_id','') !~ '^[a-f0-9-]{36}$' or coalesce(p_data->>'lease','') !~ '^[a-f0-9-]{36}$' then return null; end if;
    select * into incident from private.doug_render_watch_incidents where id=(p_data->>'incident_id')::uuid
      and lease=(p_data->>'lease')::uuid and lease_until>now() and resolved_at is null for update;
    if not found then return null; end if;
    if finish_outcome='retry' and incident.attempts<3 then
      update private.doug_render_watch_incidents set lease=null,lease_until=now()+interval '2 minutes' where id=incident.id;
      return jsonb_build_object('status','retry_scheduled');
    end if;
    update private.doug_render_watch_incidents set resolved_at=now(),lease=null,lease_until=null where id=incident.id;
    update private.doug_approval_continuations set completed_at=now(),
      outcome=case when finish_outcome in ('resume_requested','already_running') then 'completed' else 'blocked' end
    where approval_id=incident.approval_id and completed_at is null;
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
    values('render-watch:outcome:' || incident.id,'daily_status','Render Watch',
      'Render recovery for ' || incident.resource_id || ': ' || replace(finish_outcome,'_',' ') || '.', 'See the Render timeline.', 'logged');
    return jsonb_build_object('status','recorded');
  end if;
  return null;
end;
$watch$;
revoke all on function public.doug_render_watch(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.doug_render_watch(text,text,jsonb) to service_role;
notify pgrst, 'reload schema';
