create table private.prephub_recovery_email_exceptions (
 job_id uuid primary key references public.prephub_audit_outbox(id) on delete cascade,
 approved_at timestamptz not null default now(),
 expires_at timestamptz not null,
 approved_by text not null,
 reserved_at timestamptz,
 check (expires_at > approved_at and expires_at <= approved_at+interval '1 hour')
);
alter table private.prephub_recovery_email_exceptions enable row level security;
revoke all on private.prephub_recovery_email_exceptions from public,anon,authenticated;

create function public.prephub_recovery_email_exception(p_job uuid,p_email text,p_reserve boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_lead uuid;
begin
 select o.lead_id into v_lead
 from private.prephub_recovery_email_exceptions e
 join public.prephub_audit_outbox o on o.id=e.job_id
 join public.prephub_autopilot_snapshot l on l.id=o.lead_id
 where e.job_id=p_job and e.expires_at>now() and o.channel='email' and o.purpose='next_step'
   and o.event_key='access-recovery:'||o.lead_id and o.status='sending'
   and lower(btrim(l.email))=p_email and l.claimed_at is null and l.last_seen_at is null
   and public.prephub_audit_consent_email_allowed(o.lead_id)
   and exists(select from public.prephub_autopilot_settings s where s.id and not s.paused);
 if v_lead is null then return false; end if;
 if not p_reserve then return true; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_lead::text,789));
 if exists(select from public.lead_communications c where c.lead_id=v_lead and c.channel in ('email','sms','call')
      and c.direction='outbound' and c.provider_message_id is not null and c.occurred_at>now()-interval '24 hours'
      and c.template_key is distinct from 'prephub_audit_consent' and coalesce(c.template_key,'') not like '%owner_forward%')
   or exists(select from public.daisy_crm_actions a where a.lead_id=v_lead and a.kind='call'
      and a.executed_at>now()-interval '24 hours'
      and a.status in ('executing','submitted','completed','needs_review','failed'))
   or exists(select from private.prephub_engagement_touch h where h.lead_id=v_lead
      and h.held_at>now()-interval '24 hours' and h.action_id<>p_job and not exists(
        select from public.prephub_audit_outbox prior where prior.id=h.action_id
          and prior.purpose='consent' and prior.channel='email' and prior.status='sent'))
 then return false; end if;
 insert into private.prephub_engagement_touch(lead_id,channel,action_id)
 values(v_lead,'email',p_job)
 on conflict(lead_id) do update set channel=excluded.channel,action_id=excluded.action_id,held_at=now();
 update private.prephub_recovery_email_exceptions set reserved_at=coalesce(reserved_at,now()) where job_id=p_job;
 return true;
end;
$$;
revoke all on function public.prephub_recovery_email_exception(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.prephub_recovery_email_exception(uuid,text,boolean) to service_role;
