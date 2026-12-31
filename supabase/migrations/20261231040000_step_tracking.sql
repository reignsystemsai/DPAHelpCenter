-- For every client from 100% to the lender: what went out on their step, what should have gone out and didn't, and what goes out next.
create function private.step_tracking() returns table (lead_id uuid, sent jsonb, late jsonb, next jsonb, can jsonb, stop text)
language sql stable security definer set search_path to '' as $function$
  with st as (select on_since from private.home_settings where id),
  p as (select h.lead_id, h.step, h.since, l.first_name, l.phone, l.assessment, l.created_at, coalesce(l.dpa_entered_at, h.since) from_at from private.home_steps() h join public.prephub_leads l on l.id = h.lead_id
    where h.step between 1 and 5 or exists (select 1 from private.home_files f where f.lead_id = h.lead_id and f.approved_at > now() - interval '30 days')),
  c as (select p.lead_id, private.home_can_call(p.lead_id) call, private.prephub_sms_can_send(p.lead_id, private.prephub_e164(p.phone)) sms, public.prephub_audit_consent_email_allowed(p.lead_id) email from p),
  -- Only the messages these steps send. Hand-typed messages and event invites are not part of it.
  m as (select p.lead_id, q.channel ch, q.template_key k, q.status s, q.occurred_at at from p join public.lead_communications q on q.lead_id = p.lead_id
    where q.direction = 'outbound' and q.occurred_at >= p.from_at and (q.template_key ~ '^(first_days_|prephub_dpa_journey_|home_)' or q.template_key in ('dpa_welcome_call','dpa_welcome_call_link','daisy_booking_link','daisy_callback_confirmation'))
    -- The one text on the lender step that goes to the owner.
    union all select p.lead_id, h.channel, 'home_stucklender', h.status, coalesce(h.sent_at, h.created_at) from p join private.home_sends h on h.lead_id = p.lead_id where h.touch = 'stucklender' and h.status not in ('claimed','sending')),
  j as (select s.* from private.prephub_dpa_journey_steps s join p on p.lead_id = s.lead_id where p.step <= 2 or s.step = 'application_submitted'),
  f as (select d.* from private.first_days_people() d join p on p.lead_id = d.lead_id where d.submitted_at is null and d.call_at is null and not d.replied and not d.waiting),
  -- The next message on the later steps, by the same ladder that sends it.
  g as (select distinct on (n.lead_id) n.* from (select q.lead_id, case g.channel when 'call' then 'call' else g.channel end ch, g.touch k, greatest(q.base, h.follow_from, private.home_moved(q.lead_id)) + make_interval(hours => g.hrs - 9 * (q.step = 3)::integer) due
      from private.home_lane() q join p on p.lead_id = q.lead_id cross join st left join private.home_files h on h.lead_id = q.lead_id join private.home_ladder() g on g.step = q.step
      where q.step <= 5 and g.who = 'client' and (q.base >= st.on_since or h.follow_from is not null) and not private.on_hold(q.lead_id) and (g.channel <> 'call' or private.home_can_call(q.lead_id))
        and not exists (select 1 from private.home_sends z where z.lead_id = q.lead_id and z.touch = g.touch and z.who = 'client')) n order by n.lead_id, n.due),
  late as (
    select d.lead_id, d.channel ch, d.touch k, d.due from private.home_due() d join p on p.lead_id = d.lead_id where (d.who = 'client' or d.touch = 'stucklender') and d.due < now() - interval '26 hours'
    union all select h.lead_id, h.channel, h.touch, h.created_at from private.home_sends h join p on p.lead_id = h.lead_id where h.who = 'client' and h.status in ('claimed','sending') and h.created_at < now() - interval '30 minutes'
    union all select h.lead_id, h.channel, h.touch, h.created_at from private.first_days_sends h join p on p.lead_id = h.lead_id where h.status in ('claimed','sending') and h.created_at < now() - interval '30 minutes'
    union all select f.lead_id, case when f.texts then 'sms' else 'email' end, 'day2', null from f where (f.day > 2 or f.day = 2 and timezone('America/New_York',now())::time > '17:15') and (f.texts or f.emails) and not exists (select 1 from private.first_days_sends z where z.lead_id = f.lead_id and z.touch = 'day2')
    union all select f.lead_id, 'email', 'day3', null from f where (f.day > 3 or f.day = 3 and timezone('America/New_York',now())::time > '17:15') and f.emails and not exists (select 1 from private.first_days_sends z where z.lead_id = f.lead_id and z.touch = 'day3')
    union all select p.lead_id, 'call', 'first', p.created_at from p join f on f.lead_id = p.lead_id join c on c.lead_id = p.lead_id where c.call and p.created_at < now() - interval '20 hours' and p.created_at > now() - interval '3 days' and not exists (select 1 from private.welcome_calls w where w.lead_id = p.lead_id)
    union all select j.lead_id, 'email', j.step, j.due_at from j where j.email_allowed and j.due_at < now() - interval '26 hours' and not (j.step = 'ready' and j.ready_email_already_sent) and not exists (select 1 from m where m.lead_id = j.lead_id and m.ch = 'email' and m.k = 'prephub_dpa_journey_'||j.step)
    union all select j.lead_id, 'sms', j.step, j.due_at from j where j.sms_allowed and private.prephub_dpa_journey_has_text(j.step) and j.due_at < now() - interval '74 hours' and not exists (select 1 from m where m.lead_id = j.lead_id and m.ch = 'sms' and m.k = 'prephub_dpa_journey_'||j.step)),
  soon as (
    select f.lead_id, case when f.texts then 'sms' else 'email' end ch, 'day2' k, (timezone('America/New_York',now())::date + 2 - f.day + time '11:00') at time zone 'America/New_York' due from f where f.day <= 2 and (f.texts or f.emails) and not exists (select 1 from private.first_days_sends z where z.lead_id = f.lead_id and z.touch = 'day2')
    union all select f.lead_id, 'email', 'day3', (timezone('America/New_York',now())::date + 3 - f.day + time '10:00') at time zone 'America/New_York' from f where f.day <= 3 and f.emails and not exists (select 1 from private.first_days_sends z where z.lead_id = f.lead_id and z.touch = 'day3')
    union all select j.lead_id, case when j.email_allowed then 'email' else 'sms' end, j.step, j.due_at from j where j.due_at > now() and (j.email_allowed or j.sms_allowed and private.prephub_dpa_journey_has_text(j.step))
    union all select b.lead_id, 'call', 'booked', b.slot from private.doug_live_bookings b join p on p.lead_id = b.lead_id where b.slot > now() and not private.call_closed(b.id, b.slot)
    union all select g.lead_id, g.ch, g.k, g.due from g)
  select p.lead_id,
    coalesce((select jsonb_agg(jsonb_build_object('ch',m.ch,'k',m.k,'st',m.s,'at',m.at) order by m.at desc) from m where m.lead_id = p.lead_id and (p.step < 5 or m.k ~ '^home_(approved|approvedcall|stucklender)$')), '[]'),
    coalesce((select jsonb_agg(jsonb_build_object('ch',t.ch,'k',t.k,'due',t.due)) from late t where t.lead_id = p.lead_id), '[]'),
    (select jsonb_build_object('ch',s.ch,'k',s.k,'at',greatest(s.due,now())) from soon s where s.lead_id = p.lead_id order by s.due limit 1),
    jsonb_build_object('call',c.call,'sms',c.sms,'email',c.email),
    (select a.stop_reason from public.prephub_autopilot_leads a where a.lead_id = p.lead_id)
  from p join c on c.lead_id = p.lead_id $function$;
revoke all on function private.step_tracking() from public, anon, authenticated;

create function public.manager_step_tracking() returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',t.lead_id,'sent',t.sent,'late',t.late,'next',t.next,'can',t.can,'stop',t.stop)) from private.step_tracking() t), '[]');
end $function$;
revoke all on function public.manager_step_tracking() from public, anon;
grant execute on function public.manager_step_tracking() to authenticated;
