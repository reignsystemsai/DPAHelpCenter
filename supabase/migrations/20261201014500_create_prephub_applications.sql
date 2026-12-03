alter table public.lead_operations add column application_submitted_at timestamptz;

create table public.prephub_applications (
  lead_id uuid primary key references public.prephub_leads(id),
  user_id uuid not null references auth.users(id),
  encrypted_payload text not null check (length(encrypted_payload) between 32 and 300000),
  revision integer not null default 1 check (revision > 0),
  submitted_at timestamptz,
  notification_sent_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.prephub_application_audit (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.prephub_applications(lead_id),
  actor_id uuid not null,
  event text not null check (event in ('created','saved','resumed','submitted','reviewed','exported')),
  occurred_at timestamptz not null default now()
);

alter table public.prephub_applications enable row level security;
alter table public.prephub_application_audit enable row level security;
revoke all on public.prephub_applications, public.prephub_application_audit from public, anon, authenticated;
grant select, insert, update on public.prephub_applications to service_role;
grant select, insert on public.prephub_application_audit to service_role;

create function public.save_prephub_application(
  target_lead uuid, actor uuid, expected_revision integer,
  ciphertext text, submit_application boolean
)
returns table (revision integer, submitted_at timestamptz, notification_sent_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare application public.prephub_applications%rowtype;
begin
  perform 1 from public.prephub_leads l where l.id = target_lead and l.user_id = actor for update;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;

  select a.* into application from public.prephub_applications a where a.lead_id = target_lead for update;
  if found and application.user_id <> actor then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  if application.submitted_at is not null then
    if not submit_application then
      raise exception 'Application already submitted' using errcode = '40001';
    end if;
    return query select application.revision, application.submitted_at, application.notification_sent_at;
    return;
  end if;
  if coalesce(application.revision, 0) <> expected_revision then
    raise exception 'Application changed' using errcode = '40001';
  end if;

  insert into public.prephub_applications as a (lead_id,user_id,encrypted_payload,submitted_at)
  values (target_lead,actor,ciphertext,case when submit_application then now() end)
  on conflict (lead_id) do update
    set encrypted_payload = excluded.encrypted_payload,
        revision = a.revision + 1,
        updated_at = now(),
        submitted_at = excluded.submitted_at
  returning a.* into application;

  insert into public.prephub_application_audit (lead_id,actor_id,event)
  values (target_lead,actor,case when submit_application then 'submitted' when expected_revision = 0 then 'created' else 'saved' end);

  if submit_application or expected_revision=0 then
    insert into public.lead_operations (lead_id,app_started,application_submitted_at)
    values (target_lead,true,application.submitted_at)
    on conflict (lead_id) do update
      set app_started = true, application_submitted_at = coalesce(excluded.application_submitted_at,lead_operations.application_submitted_at);
  end if;

  return query select application.revision, application.submitted_at, application.notification_sent_at;
end;
$$;

revoke all on function public.save_prephub_application(uuid,uuid,integer,text,boolean) from public, anon, authenticated;
grant execute on function public.save_prephub_application(uuid,uuid,integer,text,boolean) to service_role;

create table public.prephub_application_coborrowers (
  token uuid primary key default gen_random_uuid(),
  lead_id uuid not null unique references public.prephub_applications(lead_id),
  recipient text not null,
  user_id uuid references auth.users(id),
  encrypted_payload text check (length(encrypted_payload) between 32 and 300000),
  revision integer not null default 0,
  submitted_at timestamptz
);
alter table public.prephub_application_coborrowers enable row level security;
revoke all on public.prephub_application_coborrowers from public, anon, authenticated;
grant select, insert, update, delete on public.prephub_application_coborrowers to service_role;

create function public.save_prephub_coborrower(
  invite uuid, actor uuid, expected_revision integer, ciphertext text, submit_application boolean
)
returns table (revision integer, submitted_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare entry public.prephub_application_coborrowers%rowtype;
begin
  select c.* into entry from public.prephub_application_coborrowers c
  join auth.users u on u.id = actor and u.email_confirmed_at is not null and lower(u.email) = c.recipient
  where c.token = invite and (c.user_id is null or c.user_id = actor)
  for update of c;
  if not found or exists (
    select 1 from public.prephub_applications a where a.lead_id = entry.lead_id and (a.user_id = actor or a.submitted_at is not null)
  ) then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;
  if entry.submitted_at is not null then
    if not submit_application then raise exception 'Details already submitted' using errcode = '40001'; end if;
    return query select entry.revision, entry.submitted_at;
    return;
  end if;
  if entry.revision <> expected_revision then raise exception 'Details changed' using errcode = '40001'; end if;
  update public.prephub_application_coborrowers c
  set user_id = actor, encrypted_payload = ciphertext, revision = c.revision + 1,
      submitted_at = case when submit_application then now() end
  where c.token = invite returning c.* into entry;
  insert into public.prephub_application_audit(lead_id,actor_id,event)
  values (entry.lead_id,actor,case when submit_application then 'submitted' else 'saved' end);
  return query select entry.revision, entry.submitted_at;
end;
$$;
revoke all on function public.save_prephub_coborrower(uuid,uuid,integer,text,boolean) from public, anon, authenticated;
grant execute on function public.save_prephub_coborrower(uuid,uuid,integer,text,boolean) to service_role;

-- Initialize the application key inside Vault without returning it to the deploy client.
do $$ begin
  if not exists(select 1 from vault.secrets where name='prephub_application_encryption') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'base64'),'prephub_application_encryption');
  end if;
end $$;

create function public.prephub_application_encryption_key() returns text
language sql stable security definer set search_path='' as $$
  select decrypted_secret from vault.decrypted_secrets
  where name='prephub_application_encryption' limit 1
$$;
revoke all on function public.prephub_application_encryption_key() from public,anon,authenticated;
grant execute on function public.prephub_application_encryption_key() to service_role;
