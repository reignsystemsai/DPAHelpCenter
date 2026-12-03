do $$
begin
  if not exists (select 1 from vault.secrets where name='manychat_dpa_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),
      'manychat_dpa_secret','ManyChat External Request header X-DPA-Secret');
  end if;
end $$;

create table private.manychat_requests (
  request_id uuid primary key,
  received_at timestamptz not null default now(),
  http_status integer not null,
  result text not null,
  lead_id uuid references public.prephub_leads(id) on delete set null,
  source text,
  interest text,
  is_test boolean not null default false
);
create index on private.manychat_requests (received_at desc);
create index on private.manychat_requests (lead_id,received_at desc);
alter table private.manychat_requests enable row level security;
revoke all on private.manychat_requests from public,anon,authenticated;

create table private.manychat_mail (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  step text not null,
  event_at timestamptz,
  recipient text not null,
  lease_until timestamptz,
  due_at timestamptz not null default now(),
  attempts integer not null default 0,
  status text not null default 'pending',
  detail text,
  unique(lead_id,step)
);
create index on private.manychat_mail (due_at) where status='pending';
alter table private.manychat_mail enable row level security;
revoke all on private.manychat_mail from public,anon,authenticated;

create index prephub_leads_manychat_ig_idx on public.prephub_leads ((assessment#>>'{manychat,ig_user_id}'))
  where assessment ? 'manychat';
create index prephub_leads_manychat_phone_idx on public.prephub_leads
  ((right(regexp_replace(phone,'[^0-9]','','g'),10))) where phone<>'';

create function public.manychat_authorized(p_digest text) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select encode(extensions.digest(decrypted_secret,'sha256'),'hex')=p_digest
    from vault.decrypted_secrets where name='manychat_dpa_secret' limit 1),false);
$$;

create function public.manychat_log(p_request uuid,p_status integer,p_result text)
returns void language sql security definer set search_path='' as $$
  insert into private.manychat_requests(request_id,http_status,result)
  values(p_request,p_status,left(p_result,120)) on conflict(request_id) do nothing;
$$;

create function public.manychat_upsert(p_request uuid,p_lead jsonb,p_event timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  matched public.prephub_leads;
  email_match uuid;
  phone_match uuid;
  instagram_match uuid;
  contact_match uuid;
  selected_id uuid;
  action text := 'updated';
  test boolean := coalesce((p_lead->>'is_test')::boolean,false);
  source_label constant text := 'Instagram (ManyChat)';
  profiles jsonb;
begin
  -- Handle simultaneous deliveries before checking all contact identifiers.
  perform pg_advisory_xact_lock(24560,1793);

  select l.id into email_match from public.prephub_leads l
  where lower(l.email)=p_lead->>'email' and (l.lead_id like 'DPA-MC-TEST-%')=test
  order by (l.user_id is not null) desc,l.created_at desc,l.id limit 1;

  select l.id into phone_match from public.prephub_leads l
  where l.phone<>'' and right(regexp_replace(l.phone,'[^0-9]','','g'),10)=right(p_lead->>'phone',10)
    and (l.lead_id like 'DPA-MC-TEST-%')=test
  order by (l.id=email_match) desc nulls last,(l.user_id is not null) desc,l.created_at desc,l.id limit 1;

  select l.id into instagram_match from public.prephub_leads l
  where l.assessment ? 'manychat' and l.assessment#>>'{manychat,ig_user_id}'=p_lead->>'ig_user_id'
    and (l.lead_id like 'DPA-MC-TEST-%')=test
  limit 1;

  select l.id into contact_match from public.prephub_leads l
  where l.assessment ? 'manychat' and l.assessment#>>'{manychat,manychat_contact_id}'=p_lead->>'manychat_contact_id'
    and (l.lead_id like 'DPA-MC-TEST-%')=test
  limit 1;

  selected_id:=coalesce(email_match,phone_match,instagram_match,contact_match);
  if exists(select 1 from unnest(array[email_match,phone_match,instagram_match,contact_match]) as m(id)
    where m.id is not null and m.id<>selected_id) then
    insert into private.manychat_requests values(p_request,now(),409,'identifier_conflict',null,p_lead->>'source',p_lead->>'interest',test);
    return jsonb_build_object('ok',false,'conflict',true);
  end if;

  if selected_id is not null then
    select * into matched from public.prephub_leads where id=selected_id for update;
    if exists(select 1 from public.lead_operations where lead_id=selected_id
      and (archived_at is not null or deleted_at is not null or purging_at is not null))
      or (matched.assessment#>>'{manychat,ig_user_id}' is not null and matched.assessment#>>'{manychat,ig_user_id}'<>p_lead->>'ig_user_id')
      or (matched.assessment#>>'{manychat,manychat_contact_id}' is not null and matched.assessment#>>'{manychat,manychat_contact_id}'<>p_lead->>'manychat_contact_id') then
      insert into private.manychat_requests values(p_request,now(),409,'record_needs_review',null,p_lead->>'source',p_lead->>'interest',test);
      return jsonb_build_object('ok',false,'conflict',true);
    end if;
  end if;

  profiles:=coalesce(matched.assessment->'manychat','{}'::jsonb)||
    jsonb_build_object('ig_user_id',p_lead->>'ig_user_id','ig_username',p_lead->>'ig_username',
      'manychat_contact_id',p_lead->>'manychat_contact_id','source',p_lead->>'source','interest',p_lead->>'interest','is_test',test)
    ||case when p_lead->>'interest'='live' and (selected_id is null or lower(matched.email)=p_lead->>'email')
      then jsonb_build_object('live_requested_at',now(),'live_email',p_lead->>'email') else '{}'::jsonb end;

  if selected_id is null then
    action:='created';
    profiles:=profiles||jsonb_build_object('awaiting_readiness',true);
    insert into public.prephub_leads(lead_id,email,first_name,last_name,phone,route,assessment)
    values ('DPA-MC-'||case when test then 'TEST-' else '' end||gen_random_uuid(),
      p_lead->>'email',p_lead->>'first_name',p_lead->>'last_name',p_lead->>'phone','prephub',
      jsonb_build_object('state',p_lead->>'state','source',source_label,'manychat',profiles))
    returning * into matched;
  else
    -- Keep the existing email, phone, recorded consent and score on matched accounts.
    update public.prephub_leads
      set first_name=coalesce(nullif(first_name,''),p_lead->>'first_name'),
          last_name=coalesce(nullif(last_name,''),p_lead->>'last_name'),
          assessment=assessment||jsonb_build_object('state',p_lead->>'state','source',source_label,'manychat',profiles)
      where id=selected_id returning * into matched;
  end if;

  if not test then
    if action='created' then
      insert into private.manychat_mail(lead_id,step,recipient)
      values(matched.id,'welcome',matched.email) on conflict do nothing;
    end if;
    -- A registration invitation requires the submitted DM email to match the record.
    if p_lead->>'interest'='live' and matched.nurture_track='prephub'
        and lower(matched.email)=p_lead->>'email' and p_event>now() then
      insert into private.manychat_mail(lead_id,step,event_at,recipient)
      values(matched.id,'live-'||extract(epoch from p_event)::bigint,p_event,matched.email) on conflict do nothing;
    end if;
  end if;

  insert into private.manychat_requests values (p_request,now(),200,action,matched.id,p_lead->>'source',p_lead->>'interest',test);
  return jsonb_build_object('ok',true,'lead_id',matched.lead_id,
    'created',action='created','updated',action='updated','track',matched.nurture_track);
end;
$$;

-- A first readiness assessment can reuse the unclaimed DM record only when both
-- contact fields match. Claimed records still require account verification.
create function private.link_manychat_intake() returns trigger
language plpgsql set search_path='' as $$
declare existing text;
begin
  if coalesce(new.assessment->>'submit_type','')<>'qualification_final'
     or new.assessment ? 'manychat' then return new; end if;
  perform pg_advisory_xact_lock(24560,1793);
  if exists(select 1 from public.prephub_leads where lead_id=new.lead_id) then return new; end if;
  select l.lead_id into existing from public.prephub_leads l
  left join public.lead_operations o on o.lead_id=l.id
  where l.assessment#>>'{manychat,awaiting_readiness}'='true' and l.lead_id not like 'DPA-MC-TEST-%'
    and l.user_id is null and not coalesce(o.app_started,false)
    and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    and lower(l.email)=lower(new.email) and l.phone<>''
    and right(regexp_replace(l.phone,'[^0-9]','','g'),10)=right(regexp_replace(new.phone,'[^0-9]','','g'),10)
  order by l.created_at desc,l.id limit 1;
  if existing is not null then new.lead_id:=existing; end if;
  return new;
end;
$$;
create trigger link_manychat_intake before insert on public.prephub_leads
for each row execute function private.link_manychat_intake();

create function private.keep_manychat_attribution() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.assessment ? 'manychat' and not (new.assessment ? 'manychat') then
    new.assessment:=new.assessment||jsonb_build_object(
      'manychat',(old.assessment->'manychat')||jsonb_build_object('awaiting_readiness',false),
      'source','Instagram (ManyChat)');
  end if;
  return new;
end;
$$;
create trigger keep_manychat_attribution before update of assessment on public.prephub_leads
for each row execute function private.keep_manychat_attribution();

create function public.manychat_claim_mail()
returns table(id uuid,lead_id uuid,step text,event_at timestamptz,recipient text,attempt integer)
language sql security definer set search_path='' as $$
  with due as (
    select j.id from private.manychat_mail j
    where j.status='pending' and j.due_at<=now() and coalesce(j.lease_until,'-infinity')<now()
      and exists(select 1 from public.prephub_autopilot_settings where id and not paused)
    order by j.due_at,j.id limit 5 for update skip locked
  )
  update private.manychat_mail j set lease_until=now()+interval '2 minutes',attempts=j.attempts+1
  from due where j.id=due.id returning j.id,j.lead_id,j.step,j.event_at,j.recipient,j.attempts;
$$;

create function public.manychat_finish_mail(p_id uuid,p_attempt integer,p_outcome text,p_subject text,p_receipt text)
returns void language plpgsql security definer set search_path='' as $$
declare job private.manychat_mail;
begin
  update private.manychat_mail set lease_until=null,
    status=case when p_outcome='retry' and attempts<8 then 'pending' when p_outcome='retry' then 'failed' else p_outcome end,
    due_at=now()+least(60,attempts*5)*interval '1 minute'
    where id=p_id and attempts=p_attempt and status='pending' returning * into job;
  if job.id is null or job.status='pending' then return; end if;
  insert into public.lead_communications(lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata)
  values(job.lead_id,'email','outbound','resend',
    case when job.event_at is null then 'prephub_manychat_welcome' else 'prephub_autopilot_webinar-live-manychat-invite' end,
    p_subject,'Instagram (ManyChat) · '||case when job.status='sent' then 'Accepted by email provider' else job.status end,
    job.status,p_receipt,jsonb_build_object('manychat_job',job.id));
end;
$$;

create function public.manychat_recent_requests()
returns table(request_id uuid,received_at timestamptz,http_status integer,result text,lead_id uuid,source text,interest text,is_test boolean)
language sql stable security definer set search_path='' as $$
  select r.request_id,r.received_at,r.http_status,r.result,r.lead_id,r.source,r.interest,r.is_test
  from private.manychat_requests r where (select private.is_manager()) order by r.received_at desc limit 40;
$$;

revoke all on function public.manychat_authorized(text),public.manychat_log(uuid,integer,text),
  public.manychat_upsert(uuid,jsonb,timestamptz),public.manychat_claim_mail(),
  public.manychat_finish_mail(uuid,integer,text,text,text),public.manychat_recent_requests() from public,anon,authenticated;
grant execute on function public.manychat_authorized(text),public.manychat_log(uuid,integer,text),
  public.manychat_upsert(uuid,jsonb,timestamptz),public.manychat_claim_mail(),public.manychat_finish_mail(uuid,integer,text,text,text) to service_role;
grant execute on function public.manychat_recent_requests() to authenticated;

alter function public.prephub_funnel_rows(date,date,text,text,text,integer) rename to prephub_funnel_rows_before_manychat;
revoke all on function public.prephub_funnel_rows_before_manychat(date,date,text,text,text,integer) from public,anon,authenticated;
create function public.prephub_funnel_rows(
  p_from date default null,p_to date default null,p_track text default null,p_state text default null,
  p_source text default null,p_offset integer default 0
) returns table (
  lead_id uuid, name text, source text, state text, primary_track text,
  milestones jsonb, historical_score integer, application_started boolean, preapproved boolean, under_contract boolean,
  closed boolean, last_progress timestamptz, channels jsonb
)
language sql stable security definer set search_path='' as $$
  select f.lead_id,f.name,case when l.assessment ? 'manychat' then 'Instagram (ManyChat)' else f.source end,
    f.state,f.primary_track,f.milestones,f.historical_score,f.application_started,f.preapproved,f.under_contract,
    f.closed,f.last_progress,f.channels
  from public.prephub_funnel_rows_before_manychat(p_from,p_to,p_track,p_state,p_source,p_offset) f
  join public.prephub_leads l on l.id=f.lead_id
  order by l.created_at desc,l.id;
$$;
revoke all on function public.prephub_funnel_rows(date,date,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.prephub_funnel_rows(date,date,text,text,text,integer) to authenticated;

alter function public.prephub_nurture_timeline(uuid,timestamptz,text) rename to prephub_nurture_timeline_before_manychat;
revoke all on function public.prephub_nurture_timeline_before_manychat(uuid,timestamptz,text) from public,anon,authenticated;
create function public.prephub_nurture_timeline(
  p_lead uuid,p_before timestamptz default null,p_before_key text default null
) returns table (event_id text,event_at timestamptz,kind text,detail jsonb)
language sql stable security definer set search_path='' as $$
  select * from (
    select * from public.prephub_nurture_timeline_before_manychat(p_lead,p_before,p_before_key)
    union all
    select 'manychat:'||r.request_id,r.received_at,'instagram',
      jsonb_build_object('label','Instagram (ManyChat)','status',r.result,
        'summary',concat_ws(' · ',r.source,r.interest,case when r.is_test then 'Test lead' end))
    from private.manychat_requests r
    where (select private.is_manager()) and r.lead_id=p_lead
      and (p_before is null or (r.received_at,'manychat:'||r.request_id)<(p_before,p_before_key))
  ) events order by event_at desc,event_id desc limit 51;
$$;
revoke all on function public.prephub_nurture_timeline(uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.prephub_nurture_timeline(uuid,timestamptz,text) to authenticated;

select cron.schedule('manychat-mail','*/5 * * * *',$cron$
  select net.http_post(
    url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/manychat-lead?worker=1',
    headers:=jsonb_build_object('Content-Type','application/json','X-DPA-Worker',public.prephub_autopilot_secret()),
    body:='{}'::jsonb,timeout_milliseconds:=60000)
  where exists(select 1 from private.manychat_mail where status='pending' and due_at<=now());
$cron$);
