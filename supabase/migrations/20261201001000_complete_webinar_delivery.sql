alter table public.webinar_registrations add column access_token uuid unique;
alter table public.webinar_registrations add column watched_percent integer not null default 0 check (watched_percent between 0 and 100);
alter table public.webinar_registrations add column tracking jsonb not null default '{}';

create table public.prephub_publisher_settings (
  id boolean primary key default true check (id),
  nmls text not null default '',
  business_name text not null default 'DPA Help Center',
  mailing_address text not null default '',
  social_links jsonb not null default '[]' check (jsonb_typeof(social_links) = 'array')
);
insert into public.prephub_publisher_settings default values;
alter table public.prephub_publisher_settings enable row level security;
revoke all on public.prephub_publisher_settings from anon, authenticated;
grant select, update on public.prephub_publisher_settings to authenticated;
create policy prephub_publisher_manager on public.prephub_publisher_settings for all to authenticated using (private.is_manager()) with check (private.is_manager());

create table public.prephub_email_suppressions (
  email text primary key check (email = lower(trim(email))),
  reason text not null,
  created_at timestamptz not null default now()
);
alter table public.prephub_email_suppressions enable row level security;
revoke all on public.prephub_email_suppressions from anon, authenticated;

create table public.prephub_webinar_mail (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.webinar_registrations(id) on delete cascade,
  kind text not null check (kind in ('confirmed','reminder_24h','reminder_1h','no_show')),
  due_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','working','sent','failed','canceled')),
  attempts integer not null default 0,
  lease_until timestamptz,
  provider_id text,
  unique (registration_id, kind)
);
alter table public.prephub_webinar_mail enable row level security;
revoke all on public.prephub_webinar_mail from anon, authenticated;
create index prephub_webinar_mail_due on public.prephub_webinar_mail(due_at) where status in ('pending','working');

create function public.register_prephub_webinar(p_webinar uuid, p_email text, p_first_name text, p_phone text, p_session timestamptz, p_source text, p_tracking jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  w public.webinars%rowtype;
  l uuid;
  r public.webinar_registrations%rowtype;
begin
  select * into w from public.webinars where id=p_webinar and status='active' and (video_path is not null or video_url is not null);
  if not found then return jsonb_build_object('error','unavailable'); end if;
  perform pg_advisory_xact_lock(hashtextextended(lower(p_email),0));
  select * into r from public.webinar_registrations where webinar_id=p_webinar and lower(email)=lower(p_email) and session_at=p_session order by created_at limit 1;
  if found then return jsonb_build_object('duplicate',true); end if;
  if (select count(*) from public.webinar_registrations where lower(email)=lower(p_email) and created_at>now()-interval '24 hours') >= 3 then
    return jsonb_build_object('error','registration_limit');
  end if;
  select id into l from public.prephub_leads where lower(email)=lower(p_email)
    order by (user_id is not null) desc, created_at desc limit 1;
  if l is null then
    insert into public.prephub_leads(lead_id,email,first_name,phone,route,assessment)
    values('DPA-'||gen_random_uuid(),lower(p_email),p_first_name,p_phone,'webinar',jsonb_build_object('source',p_source,'utm',p_tracking))
    returning id into l;
  end if;
  insert into public.webinar_registrations(webinar_id,lead_id,email,first_name,phone,session_at,source,tracking,access_token)
  values(p_webinar,l,lower(p_email),p_first_name,p_phone,p_session,p_source,p_tracking,gen_random_uuid()) returning * into r;
  insert into public.prephub_webinar_mail(registration_id,kind,due_at) values(r.id,'confirmed',now());
  insert into public.prephub_webinar_mail(registration_id,kind,due_at)
  select r.id,v.kind,v.due_at from (values
    ('reminder_24h',p_session-interval '24 hours'),
    ('reminder_1h',p_session-interval '1 hour'),
    ('no_show',p_session+make_interval(mins=>w.duration_minutes))
  ) v(kind,due_at) where v.due_at>now();
  return jsonb_build_object('token',r.access_token,'registration_id',r.id);
end;
$$;
revoke execute on function public.register_prephub_webinar(uuid,text,text,text,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.register_prephub_webinar(uuid,text,text,text,timestamptz,text,jsonb) to service_role;

create function public.record_prephub_webinar(p_token uuid,p_seconds integer,p_cta boolean)
returns boolean language plpgsql set search_path = '' as $$
declare
  r public.webinar_registrations%rowtype;
  w public.webinars%rowtype;
  seconds_seen integer;
begin
  select * into r from public.webinar_registrations where access_token=p_token for update;
  if not found then return false; end if;
  select * into w from public.webinars where id=r.webinar_id and status='active';
  if not found or now()<r.session_at or now()>=r.session_at+make_interval(mins=>w.duration_minutes,hours=>w.replay_hours) then return false; end if;
  seconds_seen := least(greatest(p_seconds,0),w.duration_minutes*60,
    greatest(0,floor(extract(epoch from now()-greatest(r.created_at,r.session_at)))::integer+2));
  update public.webinar_registrations set
    attended_at=case when seconds_seen>0 then coalesce(attended_at,now()) else attended_at end,
    watched_seconds=greatest(watched_seconds,seconds_seen),
    watched_percent=greatest(watched_percent,floor(seconds_seen*100.0/(w.duration_minutes*60))::integer),
    cta_clicked_at=case when p_cta and now()>=r.session_at+make_interval(mins=>w.cta_minute) then coalesce(cta_clicked_at,now()) else cta_clicked_at end
  where id=r.id;
  if seconds_seen>0 and r.attended_at is null and r.lead_id is not null then
    update public.lead_operations set department_status=jsonb_set(department_status,'{prep_fields}',
      coalesce(department_status->'prep_fields','{}')||jsonb_build_object('webinar_attended',true)
      ||case when coalesce(department_status #>> '{prep_fields,workflow_stage}','new')='new'
        then jsonb_build_object('workflow_stage','preparation') else '{}'::jsonb end)
    where lead_id=r.lead_id and archived_at is null and deleted_at is null;
  end if;
  return true;
end;
$$;
revoke execute on function public.record_prephub_webinar(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.record_prephub_webinar(uuid,integer,boolean) to service_role;

create function public.claim_prephub_webinar_mail()
returns setof public.prephub_webinar_mail language sql set search_path = '' as $$
  update public.prephub_webinar_mail set status='working',attempts=attempts+1,lease_until=now()+interval '4 minutes'
  where id in(select id from public.prephub_webinar_mail where due_at<=now() and
    (status='pending' or (status='working' and lease_until<=now()))
    order by due_at limit 20 for update skip locked) returning *;
$$;
revoke execute on function public.claim_prephub_webinar_mail() from public,anon,authenticated;
grant execute on function public.claim_prephub_webinar_mail() to service_role;

grant all on public.prephub_webinar_mail,public.prephub_publisher_settings,public.prephub_email_suppressions to service_role;
create function public.claim_prephub_webinar_confirmation(p_registration uuid)
returns setof public.prephub_webinar_mail language sql set search_path = '' as $$
  update public.prephub_webinar_mail set status='working',attempts=attempts+1,lease_until=now()+interval '4 minutes'
  where registration_id=p_registration and kind='confirmed' and status='pending' and due_at<=now() returning *;
$$;
revoke execute on function public.claim_prephub_webinar_confirmation(uuid) from public,anon,authenticated;
grant execute on function public.claim_prephub_webinar_confirmation(uuid) to service_role;

create function public.record_prephub_resend_event(p_provider_id text,p_status text,p_kind text)
returns void language sql set search_path = '' as $$
  update public.lead_communications set status=p_status,metadata=metadata||jsonb_build_object('resend_event',p_kind)
  where provider='resend' and provider_message_id=p_provider_id
  and (p_status='failed' or (case p_status when 'sent' then 1 when 'delivered' then 2 when 'opened' then 3 when 'clicked' then 4 else 0 end)
    >= (case status when 'sent' then 1 when 'delivered' then 2 when 'opened' then 3 when 'clicked' then 4 when 'failed' then 5 else 0 end));
$$;
revoke execute on function public.record_prephub_resend_event(text,text,text) from public,anon,authenticated;
grant execute on function public.record_prephub_resend_event(text,text,text) to service_role;

select vault.create_secret(gen_random_uuid()::text||gen_random_uuid()::text,'prephub_webinar_worker','Authenticates the webinar email scheduler');
create function public.prephub_webinar_worker_secret()
returns text language sql set search_path = '' security definer stable as $$
  select decrypted_secret from vault.decrypted_secrets where name='prephub_webinar_worker' limit 1;
$$;
revoke execute on function public.prephub_webinar_worker_secret() from public,anon,authenticated;
grant execute on function public.prephub_webinar_worker_secret() to service_role;

select cron.schedule('prephub-webinar-mail','* * * * *',$cron$
select net.http_post(
  url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/webinar-public?action=worker',
  headers:=jsonb_build_object('x-worker-secret',public.prephub_webinar_worker_secret(),'Content-Type','application/json'),
  body:='{}'::jsonb
);
$cron$);
