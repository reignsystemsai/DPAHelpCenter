create table public.prephub_autopilot_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  paused boolean not null default false,
  calls_released boolean not null default false,
  sms_released boolean not null default false,
  pilot_lead_id uuid references public.prephub_leads(id) on delete set null,
  intro_webinar uuid references public.webinars(id) on delete set null,
  dpa_webinar uuid references public.webinars(id) on delete set null,
  pinned_new text, pinned_engaged text, pinned_application text, community_url text,
  office_hours_weekday integer check (office_hours_weekday between 0 and 6),
  office_hours_time time, office_hours_zone text,
  production_released boolean not null default false,
  last_heartbeat_at timestamptz,
  check (not enabled or production_released or pilot_lead_id is not null)
);
insert into public.prephub_autopilot_settings(intro_webinar)
values ((select id from public.webinars where lower(title)='prephub introductory webinar' and status='active' limit 1));

create table public.prephub_autopilot_videos (
  slot text primary key check (slot in ('how','credit','dti','job','taxes','documents','savings','at100')),
  title text not null,
  object_path text check (object_path ~ '^[a-z0-9/_-]+\.mp4$'),
  updated_at timestamptz not null default now()
);
insert into public.prephub_autopilot_videos(slot,title) values
  ('how','How to use PrepHub'),('credit','Credit'),('dti','Income & Debts'),('job','Work History'),
  ('taxes','Taxes'),('documents','My Documents'),('savings','Savings & Fees'),('at100','What happens at 100%');

create table public.prephub_autopilot_leads (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  legacy_at timestamptz,
  stage text not null default 'new' check (stage in ('new','engaged','ready','applied')),
  call_attempts_total integer not null default 0,
  call_attempts_14d integer not null default 0,
  last_call_at timestamptz, last_call_outcome text,
  next_action_at timestamptz, next_action_type text check (next_action_type in ('call','email','text','video')),
  stop_reason text, callback_requested_at timestamptz,
  last_video_sent text, videos_watched text[] not null default '{}',
  last_prephub_activity_at timestamptz,
  transfer_count integer not null default 0
);

create table public.prephub_autopilot_jobs (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  step_key text not null,
  stage text not null check (stage in ('new','engaged','ready','applied')),
  channel text not null check (channel in ('email','sms','call','task')),
  video_slot text, script_number integer, voicemail boolean not null default false,
  alternate boolean not null default false,
  due_at timestamptz not null,
  expires_at timestamptz,
  status text not null default 'pending' check (status in ('pending','working','submitted','sent','canceled','needs_review','blocked')),
  detail text, provider_id text, attempts integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (lead_id,step_key)
);
create index prephub_autopilot_job_queue on public.prephub_autopilot_jobs(status,due_at);

create table public.prephub_autopilot_video_links (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  slot text not null,
  destination text,
  object_path text,
  clicked_at timestamptz, half_at timestamptz, completed_at timestamptz,
  max_seconds integer not null default 0,
  unique(lead_id,slot)
);

alter table public.prephub_autopilot_settings enable row level security;
alter table public.prephub_autopilot_videos enable row level security;
alter table public.prephub_autopilot_leads enable row level security;
alter table public.prephub_autopilot_jobs enable row level security;
alter table public.prephub_autopilot_video_links enable row level security;

revoke all on public.prephub_autopilot_settings,public.prephub_autopilot_videos,public.prephub_autopilot_leads,
  public.prephub_autopilot_jobs,public.prephub_autopilot_video_links from public,anon,authenticated;
grant select on public.prephub_autopilot_settings,public.prephub_autopilot_videos,public.prephub_autopilot_leads,
  public.prephub_autopilot_jobs,public.prephub_autopilot_video_links to authenticated;
grant update(enabled,paused,intro_webinar,dpa_webinar,pinned_new,pinned_engaged,pinned_application,community_url,
  office_hours_weekday,office_hours_time,office_hours_zone) on public.prephub_autopilot_settings to authenticated;
grant update(object_path,updated_at) on public.prephub_autopilot_videos to authenticated;
grant all on public.prephub_autopilot_settings,public.prephub_autopilot_videos,public.prephub_autopilot_leads,
  public.prephub_autopilot_jobs,public.prephub_autopilot_video_links to service_role;

create policy autopilot_manager_read_settings on public.prephub_autopilot_settings for select to authenticated using ((select public.is_manager()));
create policy autopilot_manager_read_videos on public.prephub_autopilot_videos for select to authenticated using ((select public.is_manager()));
create policy autopilot_manager_read_leads on public.prephub_autopilot_leads for select to authenticated using ((select public.is_manager()));
create policy autopilot_manager_read_jobs on public.prephub_autopilot_jobs for select to authenticated using ((select public.is_manager()));
create policy autopilot_manager_read_video_links on public.prephub_autopilot_video_links for select to authenticated using ((select public.is_manager()));
create policy autopilot_owner_settings on public.prephub_autopilot_settings for update to authenticated
 using (exists(select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner'))
 with check (exists(select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner'));
create policy autopilot_owner_videos on public.prephub_autopilot_videos for update to authenticated
 using (exists(select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner'))
 with check (exists(select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner'));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('prephub-nurture-videos','prephub-nurture-videos',false,150000000,array['video/mp4'])
on conflict(id) do nothing;
create policy autopilot_owner_video_upload on storage.objects for insert to authenticated
 with check (bucket_id='prephub-nurture-videos' and exists(
   select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner'));

create view public.prephub_autopilot_snapshot with (security_invoker=true) as
select l.id,l.lead_id,l.first_name,l.email,l.phone,l.zip,l.assessment,
 l.created_at,l.claimed_at,l.current_readiness_score,l.updated_at,l.credit_plan_request,
 o.archived_at,o.deleted_at,o.purging_at,o.app_started,o.updated_at as operation_updated_at,
 p.call_paused,p.email_paused,p.callback_requested_at,
 a.legacy_at,a.stop_reason,
 (select max(seen_at) from public.prephub_page_presence where lead_id=l.id) as last_seen_at,
 t.task_key as next_section,
 (select max(completed_at) from public.preparation_tasks where lead_id=l.id and completed) as section_completed_at,
 (select min(first_seen) from (
   select min(r.attended_at) as first_seen from public.webinar_registrations r
   join public.prephub_autopilot_settings cfg on cfg.intro_webinar=r.webinar_id
   where r.lead_id=l.id and r.watched_percent >= 50
   union all
   select min(w.started_at) from public.webinar_watch_sessions w
   join public.prephub_autopilot_settings cfg on cfg.intro_webinar=w.webinar_id
   join public.webinars webinar on webinar.id=w.webinar_id
   where w.lead_id=l.id and w.kind='on_demand'
   and w.watched_seconds*2>=coalesce(webinar.duration_seconds,webinar.duration_minutes*60)
 ) seen) as watched_at
from public.prephub_leads l
left join public.lead_operations o on o.lead_id=l.id
left join public.prephub_contact_preferences p on p.lead_id=l.id
left join public.prephub_autopilot_leads a on a.lead_id=l.id
left join lateral(select task_key from public.preparation_tasks where lead_id=l.id and not completed order by position limit 1)t on true;
revoke all on public.prephub_autopilot_snapshot from public,anon,authenticated;
grant select on public.prephub_autopilot_snapshot to service_role;

insert into public.prephub_autopilot_leads(lead_id,legacy_at)
select l.id,now() from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
where l.claimed_at is null and o.archived_at is null and o.deleted_at is null and not coalesce(o.app_started,false);

create function public.prephub_autopilot_claim(p_channels text[],p_limit integer)
returns setof public.prephub_autopilot_jobs language sql set search_path='' as $$
  with due as (
    select j.id from public.prephub_autopilot_jobs j
    join public.prephub_autopilot_settings s on s.id and s.enabled and not s.paused
    join public.prephub_autopilot_leads l on l.lead_id=j.lead_id and l.stage=j.stage
    where j.status='pending' and j.due_at<=now() and (j.expires_at is null or j.expires_at>now())
      and j.channel=any(p_channels) and (s.pilot_lead_id is null or s.pilot_lead_id=j.lead_id)
      and (j.channel<>'call' or s.calls_released) and (j.channel<>'sms' or s.sms_released)
    order by case when j.step_key='watch-no-login' then 0 else 1 end,j.due_at,j.id
    for update of j skip locked limit greatest(0,least(12,p_limit))
  )
  update public.prephub_autopilot_jobs j set status='working', attempts=j.attempts+1,updated_at=now()
  from due where j.id=due.id returning j.*
$$;
revoke all on function public.prephub_autopilot_claim(text[],integer) from public,anon,authenticated;
grant execute on function public.prephub_autopilot_claim(text[],integer) to service_role;

create function public.prephub_autopilot_webinar_link(p_webinar uuid,p_lead uuid)
returns uuid language plpgsql set search_path='' as $$
declare token uuid;
begin
  insert into public.webinar_registrations(webinar_id,lead_id,email,first_name,session_at,source,access_token)
  select w.id,l.id,l.email,coalesce(l.first_name,''),now(),'personal-on-demand',gen_random_uuid()
  from public.webinars w cross join public.prephub_leads l
  where w.id=p_webinar and w.status='active' and w.settings->>'playback'='instant' and l.id=p_lead
  on conflict (webinar_id,lead_id) where source='personal-on-demand' do update set source=excluded.source
  returning access_token into token;
  return token;
end;
$$;
revoke all on function public.prephub_autopilot_webinar_link(uuid,uuid) from public,anon,authenticated;
grant execute on function public.prephub_autopilot_webinar_link(uuid,uuid) to service_role;

select vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text,'prephub_autopilot_worker')
where not exists(select 1 from vault.secrets where name='prephub_autopilot_worker');

create function public.prephub_autopilot_secret() returns text language sql stable security definer set search_path='' as $$
select decrypted_secret from vault.decrypted_secrets where name='prephub_autopilot_worker' limit 1
$$;
revoke all on function public.prephub_autopilot_secret() from public,anon,authenticated;
grant execute on function public.prephub_autopilot_secret() to service_role;

select cron.schedule('prephub-autopilot','*/5 * * * *',$cron$
  select net.http_post(
    url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-autopilot',
    headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()),
    body := '{"action":"sweep"}'::jsonb,
    timeout_milliseconds := 30000
  );
$cron$);

-- A manager pause also disarms the legacy outreach runner. Resuming
-- Autopilot never re-arms legacy worklist runs.
create function public.prephub_autopilot_pause_legacy() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.paused and not old.paused then
    update public.prephub_followup_settings
      set workflow_paused=true, enabled=false, updated_at=now() where id;
  end if;
  return new;
end;
$$;
revoke all on function public.prephub_autopilot_pause_legacy() from public,anon,authenticated;
create trigger prephub_autopilot_pause_legacy
after update of paused on public.prephub_autopilot_settings
for each row execute function public.prephub_autopilot_pause_legacy();

create function public.prephub_capture_marketing_consent() returns trigger
language plpgsql set search_path='' as $$
declare evidence jsonb;
begin
  evidence := new.assessment->'marketing_email_consent';
  if tg_op='UPDATE' then
    if evidence is not distinct from old.assessment->'marketing_email_consent' and lower(new.email)=lower(old.email) then
      return new;
    end if;
  end if;
  if evidence->'opted_in'='true'::jsonb and evidence->>'version'='2026-12-02'
     and evidence->>'capture_method'='optional_web_checkbox' then
    new.assessment := jsonb_set(coalesce(new.assessment,'{}'::jsonb),'{marketing_email_consent}',
      jsonb_build_object('opted_in',true,'version','2026-12-02','email',lower(trim(new.email)),
        'recorded_at',now(),'capture_method','optional_web_checkbox','source','https://www.dpahelpcenter.com/',
        'disclosure','Email me PrepHub tips, webinar invitations, and reminders from DPA Help Center. I can unsubscribe at any time.'));
  else
    new.assessment := new.assessment - 'marketing_email_consent';
  end if;
  return new;
end;
$$;
revoke all on function public.prephub_capture_marketing_consent() from public,anon,authenticated;
create trigger prephub_capture_marketing_consent
before insert or update of assessment,email on public.prephub_leads
for each row execute function public.prephub_capture_marketing_consent();

create table public.prephub_autopilot_copy (
  step_key text primary key check (step_key in ('welcome','day-2','day-5','day-14','day-21','day-30','monthly','welcome-back','engaged','completed','almost-ready','ready','application','office-day','office-hour')),
  subject text not null check (length(subject) between 1 and 150),
  preheader text not null check (length(preheader) between 1 and 240),
  body text not null check (length(body) between 1 and 4000)
);
alter table public.prephub_autopilot_copy enable row level security;
revoke all on public.prephub_autopilot_copy from public,anon,authenticated;
grant select,insert,update on public.prephub_autopilot_copy to authenticated;
grant all on public.prephub_autopilot_copy to service_role;
create policy autopilot_manager_read_copy on public.prephub_autopilot_copy for select to authenticated using ((select public.is_manager()));
create policy autopilot_owner_edit_copy on public.prephub_autopilot_copy for all to authenticated
 using (exists(select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner'))
 with check (exists(select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner'));
