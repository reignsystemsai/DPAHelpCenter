create table private.doug_booking_invite_texts (
  lead_id uuid primary key references private.doug_booking_invites(lead_id),
  due_at timestamptz not null default now(),
  status text not null default 'queued'
    check(status in ('queued','sending','accepted','failed','uncertain','suppressed')),
  attempted_at timestamptz
);
alter table private.doug_booking_invite_texts enable row level security;
revoke all on private.doug_booking_invite_texts from public, anon, authenticated;

create function private.doug_enqueue_booking_invite_text()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into private.doug_booking_invite_texts(lead_id)
  select l.id from public.prephub_leads l
  where l.id=new.lead_id and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
  on conflict do nothing;
  return new;
end
$$;
revoke all on function private.doug_enqueue_booking_invite_text() from public, anon, authenticated;
create trigger doug_enqueue_booking_invite_text
after insert on private.doug_booking_notices for each row when (new.kind='invite')
execute function private.doug_enqueue_booking_invite_text();

create function public.doug_booking_invite_text_claim()
returns jsonb language sql security definer set search_path='' as $$
  with due as (
    select lead_id from private.doug_booking_invite_texts
    where status='queued' and due_at<=now()
    order by due_at,lead_id limit 12 for update skip locked
  ), claimed as (
    update private.doug_booking_invite_texts n set status='sending',attempted_at=now()
    from due where n.lead_id=due.lead_id returning n.lead_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('lead_id',c.lead_id,'token',i.token,
    'phone',private.prephub_e164(l.phone),'zip',l.zip,'state',l.nurture_state,
    'timezone',l.assessment->>'timezone',
    'can_send',o.archived_at is null and o.deleted_at is null and o.purging_at is null
       and not private.prephub_report_cohort(l.id)
       and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
       and not exists(select 1 from private.doug_live_bookings b where b.lead_id=l.id)
  )),'[]'::jsonb)
  from claimed c join private.doug_booking_invites i using (lead_id)
  join public.prephub_leads l on l.id=c.lead_id
  left join public.lead_operations o on o.lead_id=l.id
$$;

create function public.doug_booking_invite_text_result(p_lead uuid,p_status text,p_due timestamptz default null)
returns void language sql security definer set search_path='' as $$
  update private.doug_booking_invite_texts
  set status=p_status,due_at=coalesce(p_due,due_at)
  where lead_id=p_lead and status='sending'
    and (p_status<>'queued' or p_due>now())
$$;

revoke all on function public.doug_booking_invite_text_claim(),
  public.doug_booking_invite_text_result(uuid,text,timestamptz) from public, anon, authenticated;
grant execute on function public.doug_booking_invite_text_claim(),
  public.doug_booking_invite_text_result(uuid,text,timestamptz) to service_role;
