create table public.prephub_audit_outbox (
  id uuid primary key default gen_random_uuid(),
  event_key text not null,
  lead_id uuid references public.prephub_leads(id) on delete cascade,
  channel text not null check(channel in ('email','sms')),
  purpose text not null check(purpose in ('ready','handoff','reply','submitted','summary','health','consent','next_step')),
  subject text not null,
  content text not null,
  status text not null default 'pending' check(status in ('pending','sending','sent','blocked','needs_review')),
  provider_id text,
  detail text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique(event_key,channel)
);
alter table public.prephub_audit_outbox enable row level security;
revoke all on public.prephub_audit_outbox from public,anon,authenticated;
grant select,insert,update on public.prephub_audit_outbox to service_role;

create function private.prephub_audit_alert(p_key text,p_lead uuid,p_purpose text,p_subject text,p_content text)
returns void language sql set search_path='' as $$
  insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
  select p_key,p_lead,channel,p_purpose,p_subject,p_content from unnest(array['email','sms']) as channel
  on conflict(event_key,channel) do nothing;
$$;
revoke all on function private.prephub_audit_alert(text,uuid,text,text,text) from public,anon,authenticated;

create function private.prephub_audit_ready_alert()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.current_readiness_score=100 and (tg_op='INSERT' or old.current_readiness_score<>100)
     and coalesce(new.assessment#>>'{manychat,is_test}','false')<>'true'
     and private.prephub_e164(new.phone) is distinct from '+16892828783'
     and private.prephub_e164(new.phone) is distinct from '+13055189384' then
    perform private.prephub_audit_alert('ready:'||new.id,new.id,'ready','PREPHUB lead reached 100%',
      coalesce(nullif(btrim(concat_ws(' ',new.first_name,new.last_name)),''),'A lead')||
      ' reached 100% PREPHUB readiness. Review their DPA next step in Manager.');
  end if;
  return new;
end;
$$;
create trigger prephub_audit_ready_alert after insert or update of current_readiness_score on public.prephub_leads
for each row execute function private.prephub_audit_ready_alert();

create function public.prephub_audit_claim()
returns setof public.prephub_audit_outbox language sql set search_path='' as $$
  with next as (
    select id from public.prephub_audit_outbox where status='pending'
    order by case when lead_id='0bf091d3-372b-4fe4-8c16-cbc7fcda92ae' then 0 else 1 end,created_at,id
    limit 6 for update skip locked
  )
  update public.prephub_audit_outbox o set status='sending'
  from next where o.id=next.id returning o.*;
$$;
revoke all on function public.prephub_audit_claim() from public,anon,authenticated;
grant execute on function public.prephub_audit_claim() to service_role;

create function public.prephub_audit_owner_sms_allowed()
returns boolean language sql stable security definer set search_path='' as $$
  select not exists(select from private.prephub_sms_suppression where phone='+16892828783' and stopped);
$$;
revoke all on function public.prephub_audit_owner_sms_allowed() from public,anon,authenticated;
grant execute on function public.prephub_audit_owner_sms_allowed() to service_role;
