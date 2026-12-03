create table public.prephub_application_starts (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  details jsonb,
  lead_id uuid references public.prephub_leads(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index prephub_application_starts_email_time on public.prephub_application_starts(email,created_at desc);
alter table public.prephub_application_starts enable row level security;
revoke all on public.prephub_application_starts from public,anon,authenticated;
grant select,insert,update,delete on public.prephub_application_starts to service_role;

create table public.prephub_application_access (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now()
);
create index prephub_application_access_user on public.prephub_application_access(user_id);
alter table public.prephub_application_access enable row level security;
revoke all on public.prephub_application_access from public,anon,authenticated;
grant select,insert on public.prephub_application_access to service_role;

create function public.redeem_prephub_application_start(p_start uuid,p_actor uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  pending public.prephub_application_starts%rowtype;
  account_email text;
  matched public.prephub_leads%rowtype;
begin
  select lower(email) into account_email from auth.users
  where id=p_actor and email_confirmed_at is not null;
  if account_email is null then raise exception 'Verified email required' using errcode='P0002'; end if;

  perform pg_advisory_xact_lock(hashtextextended(account_email,141));
  select * into pending from public.prephub_application_starts
  where id=p_start and email=account_email and created_at>now()-interval '24 hours' for update;
  if not found then raise exception 'Application invitation expired' using errcode='P0002'; end if;

  if pending.lead_id is not null then
    select * into matched from public.prephub_leads where id=pending.lead_id and user_id=p_actor;
    if not found then raise exception 'Application unavailable' using errcode='P0002'; end if;
    return matched.id;
  end if;

  select l.* into matched from public.prephub_leads l
    left join public.lead_operations o on o.lead_id=l.id
    left join public.prephub_application_access a on a.lead_id=l.id
    where lower(l.email)=account_email and (l.user_id is null or l.user_id=p_actor)
      and o.archived_at is null and o.deleted_at is null
    order by (a.lead_id is not null) desc,(l.nurture_track='dpa') desc,l.created_at desc,l.id desc
    limit 1 for update of l;

  if not found then
    if pending.details is null then raise exception 'Application unavailable' using errcode='P0002'; end if;
    insert into public.prephub_leads(lead_id,user_id,email,first_name,last_name,phone,claimed_at,nurture_state,assessment)
    values('DPA-'||gen_random_uuid(),p_actor,account_email,pending.details->>'firstName',pending.details->>'lastName',
      pending.details->>'phone',now(),pending.details->>'state',
      jsonb_build_object('source','dpa_application','state',pending.details->>'state'))
    returning * into matched;
  elsif matched.user_id is null then
    update public.prephub_leads set user_id=p_actor,claimed_at=coalesce(claimed_at,now())
    where id=matched.id;
    update public.preparation_tasks set user_id=p_actor where lead_id=matched.id and user_id is null;
  end if;

  insert into public.prephub_application_access(lead_id,user_id) values(matched.id,p_actor)
  on conflict (lead_id) do nothing;
  update public.prephub_application_starts set lead_id=matched.id,details=null where id=p_start;
  insert into public.lead_operations(lead_id,app_started) values(matched.id,true)
  on conflict (lead_id) do update set app_started=true;
  return matched.id;
end;
$$;
revoke all on function public.redeem_prephub_application_start(uuid,uuid) from public,anon,authenticated;
grant execute on function public.redeem_prephub_application_start(uuid,uuid) to service_role;
