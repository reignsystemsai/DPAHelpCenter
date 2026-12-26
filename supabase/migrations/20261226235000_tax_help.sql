-- "Help me file my taxes": one tap in the email saves the request, the Manager shows it, and the tax emails pause for 30 days.
create table private.tax_help_requests (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  requested_at timestamptz not null default now()
);
alter table private.tax_help_requests enable row level security;
revoke all on private.tax_help_requests from public, anon, authenticated;

-- Who gets the referral. The name and number are added in the database, never in the code.
create table private.tax_partner (id boolean primary key default true check (id), name text not null, phone text not null check (phone ~ '^\+1[2-9][0-9]{9}$'), enabled boolean not null default true);
create table private.tax_help_texts (
  id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  who text not null check (who in ('client','partner')), status text not null default 'queued' check (status in ('queued','sending','sent','failed','uncertain','skipped')),
  sid text, detail text, partner_name text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table private.tax_partner enable row level security;
alter table private.tax_help_texts enable row level security;
revoke all on private.tax_partner, private.tax_help_texts from public, anon, authenticated;

create function private.tax_help_tick() returns void language sql security definer set search_path to '' as $$
  select net.http_post(url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/tax-help',
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body:='{}'::jsonb, timeout_milliseconds:=20000)
  where exists(select from private.tax_help_texts t where t.status in ('queued','sending'));
$$;
revoke all on function private.tax_help_tick() from public, anon, authenticated;

-- Hands out what is ready to send, 8 AM to 9 PM Eastern. A text that was handed out and never reported back is never sent again.
create function public.tax_help_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare h integer := extract(hour from now() at time zone 'America/New_York'); jobs jsonb;
begin
  update private.tax_help_texts set status='uncertain', updated_at=now() where status='sending' and updated_at < now()-interval '10 minutes';
  if h < 8 or h >= 21 then return '[]'::jsonb; end if;
  update private.tax_help_texts t set status='skipped', detail='No text permission', updated_at=now()
    where t.status='queued' and t.who='client' and not exists(select from public.prephub_leads l where l.id=t.lead_id and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone)));
  update private.tax_help_texts t set status='skipped', detail='Test person', updated_at=now()
    from public.prephub_leads l where l.id=t.lead_id and t.status='queued' and t.who='partner' and public.ws_is_test_lead(l.lead_id,l.email,l.assessment);
  with due as (
    select t.id from private.tax_help_texts t where t.status='queued'
      and (t.who='client' or exists(select from private.tax_partner p where p.enabled and not public.ws_sms_stopped(right(p.phone,10))))
    order by t.created_at limit 10 for update skip locked
  ), taken as (update private.tax_help_texts t set status='sending', updated_at=now(), partner_name=case when t.who='partner' then (select p.name from private.tax_partner p) end from due where t.id=due.id returning t.*)
  select coalesce(jsonb_agg(jsonb_build_object('id',k.id,'who',k.who,'first',l.first_name,'name',btrim(l.first_name||' '||coalesce(l.last_name,'')),'phone',private.prephub_e164(l.phone),
      'to',case k.who when 'client' then private.prephub_e164(l.phone) else (select p.phone from private.tax_partner p) end)),'[]'::jsonb)
    into jobs from taken k join public.prephub_leads l on l.id=k.lead_id;
  return jobs;
end $$;
create function public.tax_help_result(p_id uuid, p_status text, p_sid text default null, p_detail text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare t private.tax_help_texts;
begin
  update private.tax_help_texts set status=p_status, sid=p_sid, detail=left(p_detail,200), updated_at=now() where id=p_id and status='sending' returning * into t;
  if t.id is null then return; end if;
  if t.who='client' and p_status='sent' then
    insert into public.lead_communications(id,lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata)
      values(t.id,t.lead_id,'sms','outbound','twilio','prephub_sms_tax_help','PREPHUB tax help SMS',coalesce(left(p_detail,200),''),'sent',p_sid,'{}') on conflict(id) do nothing;
  elsif t.who='partner' then
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
      select 'tax-referral:'||t.id, case when p_status='sent' then 'completed' else 'failed' end, 'Taxes',
        left(btrim(l.first_name||' '||coalesce(l.last_name,''))||case when p_status='sent' then ' was sent to ' else ' did not reach ' end||coalesce(t.partner_name,'your tax professional')||' for tax help.',240),
        case when p_status='sent' then 'Nothing to do. They have the name and number.' else 'Call your tax professional with this client.' end,'logged'
      from public.prephub_leads l where l.id=t.lead_id on conflict (event_key) do nothing;
  end if;
end $$;
revoke all on function public.tax_help_claim(), public.tax_help_result(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.tax_help_claim(), public.tax_help_result(uuid,text,text,text) to service_role;
select cron.schedule('tax-help','*/5 * * * *','select private.tax_help_tick()');

-- A tax referral that did not reach the tax professional is a crash Doug hears about.
do $do$
declare d text := pg_get_functiondef('private.crash_watch_found()'::regprocedure); n text;
begin
  n := replace(d, $a$  -- Nurture emails$a$, $b$  select count(*) into n from private.tax_help_texts x where x.who='partner'
    and (x.status in ('failed','uncertain') and x.updated_at > now()-interval '2 hours' or x.status='queued' and x.created_at < now()-interval '14 hours');
  if n > 0 then return query select 'tax_referral', n||' tax referral'||case when n=1 then '' else 's' end||' did not reach your tax professional.', 'See who in the Manager, Taxes, Asked for help filing.'; end if;

  -- Nurture emails$b$);
  if n=d then raise exception 'crash watch section not found'; end if;
  execute n;
end $do$;

create function public.prephub_tax_help(p_ask boolean default false) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare target uuid; at timestamptz; who text;
begin
  select public.prephub_credit_plan_target(l.id, auth.uid()) into target from public.prephub_leads l
    where l.user_id=auth.uid() order by l.created_at desc limit 1;
  if target is null then raise exception 'Sign in to PREPHUB first'; end if;
  if p_ask and not exists(select from private.tax_help_requests r where r.lead_id=target and r.requested_at > now()-interval '30 days') then
    select btrim(l.first_name||' '||coalesce(l.last_name,'')) into who from public.prephub_leads l where l.id=target;
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
      values('tax-help:'||target||':'||to_char(now(),'YYYYMMDD'),'hot_lead','Taxes',left(who||' asked for help filing their taxes.',240),'They are being sent to your tax professional now.','logged')
      on conflict (event_key) do nothing;
    insert into private.tax_help_requests as r(lead_id) values(target)
    on conflict (lead_id) do update set requested_at=now();
    insert into private.tax_help_texts(lead_id,who) values(target,'client'),(target,'partner');
    perform private.tax_help_tick();
  end if;
  select r.requested_at into at from private.tax_help_requests r where r.lead_id=target and r.requested_at > now()-interval '30 days';
  return jsonb_build_object('asked', at is not null, 'at', at);
end $$;
revoke all on function public.prephub_tax_help(boolean) from public, anon;
grant execute on function public.prephub_tax_help(boolean) to authenticated;

create function public.manager_tax_help() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  -- Everyone who asked, whether the tax professional got them, and who holds each partner spot. Credit stays open until a partner is turned on.
  return jsonb_build_object(
    'asked', coalesce((select jsonb_object_agg(r.lead_id, r.requested_at) from private.tax_help_requests r), '{}'::jsonb),
    'partners', jsonb_build_object('tax',(select p.name from private.tax_partner p where p.enabled),
      'credit',(select p.name from private.prephub_referral_partners p where p.enabled and p.service='Credit repair' limit 1)),
    'sent', coalesce((select jsonb_agg(q order by q.at desc) from (
      select t.lead_id id, 'tax' kind, t.status, coalesce(t.partner_name,(select p.name from private.tax_partner p)) partner, t.updated_at at from private.tax_help_texts t where t.who='partner' and t.status<>'skipped'
      union all
      select r.lead_id, 'credit', 'sent', p.name, r.sent_at from private.prephub_partner_referrals r join private.prephub_referral_partners p on p.key=r.partner where p.service='Credit repair' and r.sent_at is not null) q), '[]'::jsonb));
end $$;
revoke all on function public.manager_tax_help() from public, anon;
grant execute on function public.manager_tax_help() to authenticated;

create function public.prephub_tax_help_open(p_lead uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists(select from private.tax_help_requests r where r.lead_id=p_lead and r.requested_at > now()-interval '30 days');
$$;
revoke all on function public.prephub_tax_help_open(uuid) from public, anon, authenticated;
grant execute on function public.prephub_tax_help_open(uuid) to service_role;
