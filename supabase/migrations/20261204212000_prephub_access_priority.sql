create function public.prephub_enqueue_access_recovery()
returns integer language plpgsql security definer set search_path='' as $$
declare queued integer;
begin
  insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content,available_at)
  select 'access-recovery:'||l.id,l.id,'email','next_step',
    case when l.nurture_track='dpa' then 'Your personal DPA application link' else 'Open your PREPHUB plan in one tap' end,
    case when l.nurture_track='dpa' then 'Use your personal sign-in link below to start or return to the DPA application.'
      else 'Your personal link takes you straight to your PREPHUB plan. Open it to see your next step.' end,
    greatest(now(),coalesce(most_recent.at+interval '24 hours',now()))
  from public.prephub_autopilot_snapshot l
  left join lateral (
    select max(t.occurred_at) at from public.lead_communications t where t.lead_id=l.id
      and t.direction='outbound' and t.channel in ('email','sms','call') and t.provider_message_id is not null
      and t.template_key not like '%owner_forward%'
  ) most_recent on true
  where l.claimed_at is null and l.last_seen_at is null
    and public.prephub_audit_consent_email_allowed(l.id)
    and l.lead_id !~* '(^test|[-_]test[-_])'
    and not exists(select from public.prephub_leads person where person.id=l.id and lower(first_name) in ('test','qa'))
  order by l.created_at
  on conflict(event_key,channel) do nothing;
  get diagnostics queued=row_count;
  return queued;
end;
$$;
revoke all on function public.prephub_enqueue_access_recovery() from public,anon,authenticated;
grant execute on function public.prephub_enqueue_access_recovery() to service_role;

create function public.prephub_access_priority_pending(p_lead uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.prephub_audit_outbox o where o.lead_id=p_lead
    and o.event_key like 'access-recovery:%' and o.status in ('pending','sending'));
$$;
revoke all on function public.prephub_access_priority_pending(uuid) from public,anon,authenticated;
grant execute on function public.prephub_access_priority_pending(uuid) to service_role;
