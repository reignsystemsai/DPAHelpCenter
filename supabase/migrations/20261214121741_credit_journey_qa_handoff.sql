-- The QA 1003 and calendar invitation are intentionally separate from the
-- production application, booking, appointment, and notice tables.
create table private.credit_journey_qa_handoff (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  application_ref text unique not null default ('qa-credit-1003-'||gen_random_uuid()::text),
  draft jsonb not null,
  booking_token text unique not null default encode(extensions.gen_random_bytes(24),'hex'),
  expires_at timestamptz not null default now()+interval '7 days'
);
create table private.credit_journey_qa_entry (
  token_hash bytea primary key,
  lead_id uuid not null references private.credit_journey_qa_handoff(lead_id) on delete cascade,
  expires_at timestamptz not null,
  redeemed_at timestamptz
);
alter table private.credit_journey_qa_handoff enable row level security;
alter table private.credit_journey_qa_entry enable row level security;
revoke all on private.credit_journey_qa_handoff,private.credit_journey_qa_entry from public,anon,authenticated;

create function public.prephub_credit_qa_provision()
returns boolean language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  if exists(select 1 from private.credit_journey_release where enabled_at is not null)
    then raise exception 'Credit Journey real-lead delivery must be off'; end if;
  select l.id into target from public.prephub_leads l
  where lower(trim(l.email))='drtglobal+prep1213@gmail.com' and private.prephub_report_cohort(l.id)
  order by l.created_at desc,l.id limit 1;
  if target is null then raise exception 'Designated QA lead not found'; end if;
  insert into private.credit_journey_qa_handoff(lead_id,draft) values(target,
    '{"borrowers":[{"firstName":"QA","lastName":"Test Application","email":"drtglobal+prep1213@gmail.com"}],"loan":{}}')
  on conflict(lead_id) do update set expires_at=now()+interval '7 days';
  return true;
end;
$$;

create function public.prephub_credit_qa_link(p_lead uuid,p_kind text)
returns text language plpgsql security definer set search_path='' as $$
declare fixture private.credit_journey_qa_handoff;
declare secret uuid:=gen_random_uuid();
begin
  select q.* into fixture from private.credit_journey_qa_handoff q
  join public.prephub_leads l on l.id=q.lead_id
  where q.lead_id=p_lead and q.expires_at>now()
    and lower(trim(l.email))='drtglobal+prep1213@gmail.com' and private.prephub_report_cohort(l.id);
  if not found then return null; end if;
  if p_kind='booking' then
    return 'https://www.dpahelpcenter.com/booking/#'||fixture.booking_token;
  elsif p_kind='application' then
    insert into private.credit_journey_qa_entry(token_hash,lead_id,expires_at)
    values(extensions.digest(secret::text,'sha256'),p_lead,fixture.expires_at);
    return 'https://www.dpahelpcenter.com/application/#entry='||secret::text;
  end if;
  return null;
end;
$$;

create function public.prephub_credit_qa_redeem(p_token uuid)
returns jsonb language sql security definer set search_path='' as $$
  update private.credit_journey_qa_entry e set redeemed_at=now()
  from private.credit_journey_qa_handoff q join public.prephub_leads l on l.id=q.lead_id
  where e.lead_id=q.lead_id and e.token_hash=extensions.digest(p_token::text,'sha256')
    and e.redeemed_at is null and e.expires_at>now() and q.expires_at>now()
    and lower(trim(l.email))='drtglobal+prep1213@gmail.com' and private.prephub_report_cohort(l.id)
  returning jsonb_build_object('email',l.email,'lead_id',q.application_ref,'destination','application')
$$;

create function public.prephub_credit_qa_application(p_reference text,p_user uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select q.draft from private.credit_journey_qa_handoff q
  join public.prephub_leads l on l.id=q.lead_id
  join auth.users u on lower(trim(u.email))=lower(trim(l.email)) and u.email_confirmed_at is not null
  where q.application_ref=p_reference and q.expires_at>now() and u.id=p_user
    and lower(trim(l.email))='drtglobal+prep1213@gmail.com' and private.prephub_report_cohort(l.id)
$$;

create function public.prephub_credit_qa_booking(p_token text,p_action text)
returns jsonb language sql stable security definer set search_path='' as $$
  select case
    when q.expires_at<=now() then jsonb_build_object('error','This QA booking invitation has expired.')
    when p_action<>'list' then jsonb_build_object('error','QA calendar invitations cannot reserve or join an appointment.')
    else jsonb_build_object('qa',true,'slots',coalesce(
      (select jsonb_agg(slot order by slot) from private.doug_available_slots() as available(slot)),'[]'::jsonb))
  end
  from private.credit_journey_qa_handoff q where q.booking_token=p_token
$$;

revoke all on function public.prephub_credit_qa_provision(), public.prephub_credit_qa_link(uuid,text),
  public.prephub_credit_qa_redeem(uuid), public.prephub_credit_qa_application(text,uuid),
  public.prephub_credit_qa_booking(text,text) from public,anon,authenticated;
grant execute on function public.prephub_credit_qa_provision(), public.prephub_credit_qa_link(uuid,text),
  public.prephub_credit_qa_redeem(uuid), public.prephub_credit_qa_application(text,uuid),
  public.prephub_credit_qa_booking(text,text) to service_role;
