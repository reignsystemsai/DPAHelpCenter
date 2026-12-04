create table private.prephub_entry_links (
  token_hash bytea primary key,
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  email text not null,
  destination text not null check(destination in ('prephub','application')),
  expires_at timestamptz not null default now()+interval '7 days',
  redeemed_at timestamptz
);
alter table private.prephub_entry_links enable row level security;

create function public.prephub_issue_entry_link(p_lead uuid,p_destination text)
returns uuid language plpgsql security definer set search_path='' as $$
declare secret uuid:=gen_random_uuid();
begin
  if p_destination not in ('prephub','application') then return null; end if;
  insert into private.prephub_entry_links(token_hash,lead_id,email,destination)
  select extensions.digest(secret::text,'sha256'),l.id,lower(trim(l.email)),p_destination
  from public.prephub_autopilot_snapshot l
  where l.id=p_lead and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and l.email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    and (p_destination='prephub' or l.nurture_track='dpa');
  if not found then return null; end if;
  return secret;
end;
$$;

create function public.prephub_redeem_entry_link(p_token uuid)
returns jsonb language sql security definer set search_path='' as $$
  update private.prephub_entry_links r set redeemed_at=now()
  from public.prephub_autopilot_snapshot l
  where r.token_hash=extensions.digest(p_token::text,'sha256') and r.lead_id=l.id
    and r.email=lower(trim(l.email)) and r.redeemed_at is null and r.expires_at>now()
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and (r.destination='prephub' or l.nurture_track='dpa')
  returning jsonb_build_object('email',r.email,'lead_id',l.lead_id,'destination',r.destination);
$$;
revoke all on function public.prephub_issue_entry_link(uuid,text),public.prephub_redeem_entry_link(uuid) from public,anon,authenticated;
grant execute on function public.prephub_issue_entry_link(uuid,text),public.prephub_redeem_entry_link(uuid) to service_role;

create function public.prephub_issue_sms_entry(p_job uuid,p_destination text)
returns uuid language sql security definer set search_path='' as $$
  select public.prephub_issue_entry_link(q.lead_id,p_destination)
  from private.prephub_sms_queue q
  where q.id=p_job and q.status='working' and q.kind<>'owner_forward' and not q.is_test
    and private.prephub_sms_can_send(q.lead_id,q.phone);
$$;
revoke all on function public.prephub_issue_sms_entry(uuid,text) from public,anon,authenticated;
grant execute on function public.prephub_issue_sms_entry(uuid,text) to service_role;
