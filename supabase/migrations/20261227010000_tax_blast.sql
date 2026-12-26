-- One-time "Need help filing your taxes?" message. The list is added in the database; names never go in the code.
create table private.tax_blast (
  id uuid primary key default gen_random_uuid(), lead_id uuid not null unique references public.prephub_leads(id) on delete cascade,
  channel text not null check (channel in ('email','sms')), send_at timestamptz not null,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','uncertain','skipped')),
  sid text, detail text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table private.tax_blast enable row level security;
revoke all on private.tax_blast from public, anon, authenticated;

create or replace function private.tax_help_tick() returns void language sql security definer set search_path to '' as $$
  select net.http_post(url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/tax-help',
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body:='{}'::jsonb, timeout_milliseconds:=20000)
  where exists(select from private.tax_help_texts t where t.status in ('queued','sending'))
     or exists(select from private.tax_blast b where b.status='sending' or b.status='queued' and b.send_at<=now());
$$;

-- 9 AM to 8 PM Eastern. Permission is checked again right before each one goes, and nobody who already asked gets it.
create function public.tax_blast_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare h integer := extract(hour from now() at time zone 'America/New_York'); jobs jsonb;
begin
  update private.tax_blast set status='uncertain', updated_at=now() where status='sending' and updated_at < now()-interval '10 minutes';
  if h < 9 or h >= 20 then return '[]'::jsonb; end if;
  update private.tax_blast b set status='skipped', updated_at=now(), detail=case when exists(select from private.tax_help_requests r where r.lead_id=b.lead_id) then 'Already asked for tax help' else 'No permission now' end
    where b.status='queued' and b.send_at<=now() and (exists(select from private.tax_help_requests r where r.lead_id=b.lead_id)
      or not exists(select from public.prephub_leads l where l.id=b.lead_id and not public.ws_is_test_lead(l.lead_id,l.email,l.assessment)
        and case b.channel when 'email' then public.prephub_audit_consent_email_allowed(l.id) else private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone)) end));
  with due as (select b.id from private.tax_blast b where b.status='queued' and b.send_at<=now() order by b.created_at,b.id limit 8 for update skip locked),
  taken as (update private.tax_blast b set status='sending', updated_at=now() from due where b.id=due.id returning b.*)
  select coalesce(jsonb_agg(jsonb_build_object('id',k.id,'lead',k.lead_id,'channel',k.channel,'first',nullif(initcap(btrim(l.first_name)),''),'email',lower(btrim(l.email)),'phone',private.prephub_e164(l.phone))),'[]'::jsonb)
    into jobs from taken k join public.prephub_leads l on l.id=k.lead_id;
  return jobs;
end $$;
create function public.tax_blast_result(p_id uuid, p_status text, p_sid text default null, p_detail text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare b private.tax_blast;
begin
  update private.tax_blast set status=p_status, sid=p_sid, detail=left(p_detail,200), updated_at=now() where id=p_id and status='sending' returning * into b;
  if b.id is not null and p_status='sent' then
    insert into public.lead_communications(id,lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata)
      values(b.id,b.lead_id,b.channel,'outbound',case b.channel when 'email' then 'resend' else 'twilio' end,'tax_help_offer_'||b.channel,'Need help filing your taxes?','Offered tax help','sent',p_sid,'{}') on conflict(id) do nothing;
  end if;
end $$;
revoke all on function public.tax_blast_claim(), public.tax_blast_result(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.tax_blast_claim(), public.tax_blast_result(uuid,text,text,text) to service_role;
