create table public.doug_business_alerts (
  event_key text primary key check (char_length(event_key) between 1 and 160),
  kind text not null check (kind in ('completed', 'blocked', 'failed', 'approval_needed', 'hot_lead', 'phil_reply')),
  source text not null check (char_length(source) between 1 and 60),
  summary text not null check (char_length(summary) between 1 and 240),
  next_step text not null check (char_length(next_step) between 1 and 160),
  sms_status text not null default 'sending'
    check (sms_status in ('pending', 'sending', 'sent', 'blocked', 'failed', 'uncertain')),
  sms_provider_id text,
  created_at timestamptz not null default now()
);
alter table public.doug_business_alerts enable row level security;
revoke all on public.doug_business_alerts from public, anon, authenticated;
grant select, insert, update on public.doug_business_alerts to service_role;

create function private.log_doug_hot_lead_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.channel = 'sms' and new.purpose = 'ready' and new.lead_id is not null then
    insert into public.doug_business_alerts
      (event_key, kind, source, summary, next_step, sms_status, sms_provider_id, created_at)
    values ('audit:' || new.id, 'hot_lead', 'PREPHUB', left(new.subject, 240), 'Review the lead in Manager.',
      case when new.status = 'needs_review' then 'uncertain' else new.status end, new.provider_id, new.created_at)
    on conflict (event_key) do update
      set sms_status = excluded.sms_status, sms_provider_id = excluded.sms_provider_id;
  end if;
  return new;
end;
$$;
revoke all on function private.log_doug_hot_lead_alert() from public, anon, authenticated;
create trigger doug_business_alert_hot_lead
after insert or update of status, provider_id on public.prephub_audit_outbox
for each row execute function private.log_doug_hot_lead_alert();
