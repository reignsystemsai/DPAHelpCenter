create table private.prephub_referral_partners (
  key text primary key check (key in ('phil','alpha')),
  name text not null,
  service text not null,
  phone text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email text,
  fee_cents integer check (fee_cents >= 0),
  enabled boolean not null default false,
  check (not enabled or (phone is not null and email is not null))
);

insert into private.prephub_referral_partners (key,name,service,phone,email) values
  ('phil','Phil','Credit repair','+16176909389','info@agodiglobal.com'),
  ('alpha','Alpha','Tradeline assessment',null,null);

create table private.prephub_partner_consents (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  profile_id uuid not null references public.prephub_leads(id) on delete cascade,
  user_id uuid not null,
  version text not null check (version='sweep-partners-v1'),
  disclosure text not null,
  consented_at timestamptz not null default now()
);

create table private.prephub_partner_referrals (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references private.prephub_partner_consents(lead_id) on delete cascade,
  partner text not null references private.prephub_referral_partners(key),
  plan_key text not null default 'sweep' check (plan_key='sweep'),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  reminder_claimed_at timestamptz,
  fee_cents integer check (fee_cents >= 0),
  sms_to text,
  email_to text,
  acknowledged_at timestamptz,
  acknowledged_channel text check (acknowledged_channel in ('sms','email')),
  unique (lead_id,partner)
);

create table private.prephub_partner_dispatch (
  referral_id uuid not null references private.prephub_partner_referrals(id) on delete cascade,
  channel text not null check (channel in ('sms','email')),
  status text not null default 'queued' check (status in ('queued','claimed','accepted','review')),
  claimed_at timestamptz,
  provider_id text,
  primary key (referral_id,channel)
);

create table private.prephub_partner_inbound (
  channel text not null,
  provider_event_id text not null,
  received_at timestamptz not null default now(),
  primary key (channel,provider_event_id)
);

create table private.prephub_partner_invoices (
  id uuid primary key default gen_random_uuid(),
  partner text not null references private.prephub_referral_partners(key),
  week_start date not null,
  created_at timestamptz not null default now(),
  issued_at timestamptz,
  due_on date,
  paid_at timestamptz,
  unique (partner,week_start),
  check (issued_at is null or due_on is not null),
  check (paid_at is null or issued_at is not null)
);

create table private.prephub_partner_invoice_lines (
  invoice_id uuid not null references private.prephub_partner_invoices(id) on delete cascade,
  referral_id uuid not null unique references private.prephub_partner_referrals(id) on delete cascade,
  fee_cents integer check (fee_cents >= 0),
  primary key (invoice_id,referral_id)
);

create table private.prephub_partner_owner_events (
  event_key text primary key,
  kind text not null check (kind in ('phil_reply','blocked')),
  summary text not null,
  next_step text not null,
  created_at timestamptz not null default now(),
  reported_at timestamptz
);

do $$
declare relation text;
begin
  foreach relation in array array[
    'prephub_referral_partners','prephub_partner_consents','prephub_partner_referrals',
    'prephub_partner_dispatch','prephub_partner_inbound','prephub_partner_invoices',
    'prephub_partner_invoice_lines','prephub_partner_owner_events'
  ] loop
    execute format('alter table private.%I enable row level security',relation);
    execute format('revoke all on private.%I from public, anon, authenticated',relation);
  end loop;
end $$;

-- Called only after the workbook verifies the signed-in user's access token.
create function public.prephub_accept_sweep_partner_consent(p_profile uuid,p_user uuid,p_version text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  target uuid;
begin
  if p_version is distinct from 'sweep-partners-v1' then return false; end if;
  target := public.prephub_credit_plan_target(p_profile,p_user);
  perform 1 from public.prephub_leads l
    where l.id=target and l.credit_plan_request->>'plan_key'='sweep' for update;
  if not found then return false; end if;

  insert into private.prephub_partner_consents(lead_id,profile_id,user_id,version,disclosure)
  values (target,p_profile,p_user,p_version,
    'I authorize DPA Help Center to share my name, phone, email, state, readiness percentage, preparation areas, and selected plan with Phil (Agodi Global) for credit repair and Alpha for a tradeline assessment. This is optional and does not authorize payment.')
  on conflict (lead_id) do nothing;
  update public.prephub_leads set credit_plan_request=credit_plan_request||'{"partner_consent_recorded":true}'::jsonb where id=target;
  insert into private.prephub_partner_referrals(lead_id,partner)
    select target,key from private.prephub_referral_partners on conflict (lead_id,partner) do nothing;
  insert into private.prephub_partner_dispatch(referral_id,channel)
    select r.id,channel from private.prephub_partner_referrals r cross join (values ('sms'),('email')) as c(channel)
    where r.lead_id=target on conflict (referral_id,channel) do nothing;
  return true;
end;
$$;

create function public.prephub_claim_partner_dispatch()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  job record;
begin
  select d.referral_id,d.channel,p.name,p.service,p.phone,p.email,p.fee_cents,
    l.first_name,l.last_name,l.email as lead_email,l.phone as lead_phone,l.assessment,l.current_readiness_score,l.focus_areas
  into job
  from private.prephub_partner_dispatch d
  join private.prephub_partner_referrals r on r.id=d.referral_id
  join private.prephub_referral_partners p on p.key=r.partner and p.enabled
  join private.prephub_partner_consents c on c.lead_id=r.lead_id
  join public.prephub_leads l on l.id=r.lead_id
  left join public.lead_operations o on o.lead_id=l.id
  where d.status='queued' and l.credit_plan_request->>'plan_key'='sweep'
    and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    and not coalesce(l.assessment->>'owner_test'='true',false)
    and not coalesce(l.assessment#>>'{test_cohort,is_test}'='true',false)
    and not coalesce(l.assessment#>>'{manychat,is_test}'='true',false)
    and l.lead_id not like 'DPA-MC-TEST-%'
    and (r.sms_to is null or r.sms_to=p.phone) and (r.email_to is null or r.email_to=p.email)
    and not exists (
      select 1 from private.prephub_partner_referrals outstanding
      where outstanding.partner=r.partner and outstanding.id<>r.id
        and outstanding.sms_to is not null and outstanding.acknowledged_at is null
    )
  order by r.created_at,d.channel desc limit 1 for update of d,r,p skip locked;
  if not found then return null; end if;
  update private.prephub_partner_referrals set sms_to=job.phone,email_to=job.email,fee_cents=job.fee_cents
    where id=job.referral_id and sms_to is null;
  update private.prephub_partner_dispatch set status='claimed',claimed_at=now()
    where referral_id=job.referral_id and channel=job.channel;
  return to_jsonb(job);
end;
$$;

create function public.prephub_claim_partner_reminder() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  candidate record;
begin
  select r.id as referral_id,p.phone,p.service into candidate
  from private.prephub_partner_referrals r
  join private.prephub_referral_partners p on p.key=r.partner and p.enabled
  join public.prephub_leads l on l.id=r.lead_id
  left join public.lead_operations o on o.lead_id=l.id
  where r.acknowledged_at is null and r.reminder_claimed_at is null
    and r.sent_at<=now()-interval '2 hours' and r.sms_to=p.phone
    and l.credit_plan_request->>'plan_key'='sweep'
    and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    and not exists (select 1 from private.prephub_partner_dispatch d
      where d.referral_id=r.id and d.status in ('queued','claimed'))
  order by r.sent_at limit 1 for update of r,p skip locked;
  if not found then return null; end if;
  update private.prephub_partner_referrals set reminder_claimed_at=now() where id=candidate.referral_id;
  return to_jsonb(candidate)||'{"channel":"sms"}'::jsonb;
end;
$$;

create function public.prephub_finish_partner_dispatch(p_referral uuid,p_channel text,p_provider_id text)
returns void language plpgsql security definer set search_path='' as $$
begin
  update private.prephub_partner_dispatch
  set status=case when p_provider_id is null then 'review' else 'accepted' end,provider_id=p_provider_id
  where referral_id=p_referral and channel=p_channel and status='claimed';
  if not found then return; end if;
  if p_provider_id is not null then
    update private.prephub_partner_referrals set sent_at=coalesce(sent_at,now()) where id=p_referral;
  else
    insert into private.prephub_partner_owner_events(event_key,kind,summary,next_step)
    values ('partner-dispatch:'||p_referral||':'||p_channel,'blocked',
      'A partner referral delivery needs review.','Check the provider before retrying the referral.')
    on conflict do nothing;
  end if;
end;
$$;

-- The SMS and email ingress call this only after verifying the provider and the incoming body.
create function public.prephub_ack_partner_referral(
  p_channel text,p_sender text,p_event_id text,p_reference uuid default null
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  match_ids uuid[];
  matched private.prephub_partner_referrals;
begin
  if p_channel not in ('sms','email') or nullif(p_event_id,'') is null then return false; end if;
  insert into private.prephub_partner_inbound (channel,provider_event_id)
  values (p_channel,p_event_id) on conflict do nothing;
  if not found then return false; end if;

  select array_agg(r.id) into match_ids from private.prephub_partner_referrals r
    join private.prephub_partner_dispatch d on d.referral_id=r.id and d.channel=p_channel
    where d.status in ('claimed','accepted','review') and r.acknowledged_at is null
      and (p_reference is null or p_reference=r.id)
      and case when p_channel='sms' then r.sms_to=p_sender else lower(r.email_to)=lower(p_sender) end;
  if coalesce(cardinality(match_ids),0)<>1 then return false; end if;
  update private.prephub_partner_referrals set acknowledged_at=now(),acknowledged_channel=p_channel,
    sent_at=coalesce(sent_at,now())
    where id=match_ids[1] and acknowledged_at is null returning * into matched;
  if not found then return false; end if;

  if matched.partner='phil' then
    insert into public.lead_operations(lead_id,department_status)
    values (matched.lead_id,'{"credit_repair":"Credit Repair Started"}'::jsonb)
    on conflict (lead_id) do update set department_status=coalesce(public.lead_operations.department_status,'{}'::jsonb)||excluded.department_status;
  end if;
  insert into public.lead_notes(lead_id,body) values (matched.lead_id,
    case when matched.partner='phil' then 'Credit Repair Started · Phil acknowledged the referral'
      else 'Tradeline Assessment Started · Alpha acknowledged the referral' end);
  insert into private.prephub_partner_owner_events(event_key,kind,summary,next_step)
    values ('partner-ack:'||matched.id,'phil_reply',
      case when matched.partner='phil' then 'Phil acknowledged a referral. Credit Repair Started.'
        else 'Alpha acknowledged a tradeline assessment referral.' end,
      'Review the PREPHUB lead timeline.')
    on conflict do nothing;
  return true;
end;
$$;

create function public.prephub_build_partner_invoices()
returns void language plpgsql security definer set search_path='' as $$
declare
  current_week date := date_trunc('week',now() at time zone 'America/New_York')::date;
begin
  insert into private.prephub_partner_owner_events(event_key,kind,summary,next_step)
  select 'partner-dispatch-stale:'||d.referral_id||':'||d.channel,'blocked',
    'A partner referral is missing its delivery outcome.','Check the provider before retrying the referral.'
  from private.prephub_partner_dispatch d where d.status='claimed' and d.claimed_at<now()-interval '10 minutes'
  on conflict do nothing;
  insert into private.prephub_partner_owner_events(event_key,kind,summary,next_step)
  select 'partner-reminder-unanswered:'||r.id,'blocked',
    p.name||' has not acknowledged a referral.','Review the referral timeline before following up.'
  from private.prephub_partner_referrals r join private.prephub_referral_partners p on p.key=r.partner
  where r.acknowledged_at is null and r.reminder_claimed_at<=now()-interval '2 hours'
  on conflict do nothing;
  insert into private.prephub_partner_invoices(partner,week_start)
    select distinct partner,date_trunc('week',sent_at at time zone 'America/New_York')::date
    from private.prephub_partner_referrals where (sent_at at time zone 'America/New_York')::date<current_week
    on conflict (partner,week_start) do nothing;

  insert into private.prephub_partner_invoice_lines(invoice_id,referral_id,fee_cents)
    select i.id,r.id,coalesce(r.fee_cents,p.fee_cents)
    from private.prephub_partner_referrals r
    join private.prephub_partner_invoices i on i.partner=r.partner
      and i.week_start=date_trunc('week',r.sent_at at time zone 'America/New_York')::date
    join private.prephub_referral_partners p on p.key=r.partner
    where i.issued_at is null
    on conflict (referral_id) do update set fee_cents=coalesce(private.prephub_partner_invoice_lines.fee_cents,excluded.fee_cents);

  insert into private.prephub_partner_owner_events(event_key,kind,summary,next_step)
    select 'partner-invoice-unpaid:'||i.id,'blocked',p.name||' has an overdue referral invoice.',
      'Review the invoice in the partner ledger.'
    from private.prephub_partner_invoices i join private.prephub_referral_partners p on p.key=i.partner
    where i.issued_at is not null and i.paid_at is null and i.due_on<(now() at time zone 'America/New_York')::date
    on conflict do nothing;
end;
$$;

create function public.prephub_partner_invoice_review()
returns setof jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('invoice_id',i.id,'partner',p.name,'week_start',i.week_start,
    'issued_at',i.issued_at,'paid_at',i.paid_at,'due_on',i.due_on,
    'total_cents',case when count(*) filter (where line.fee_cents is null)=0 then sum(line.fee_cents) end,
    'referrals',jsonb_agg(jsonb_build_object('client',concat_ws(' ',l.first_name,l.last_name),
      'date',r.sent_at,'plan',r.plan_key,'partner',p.name,'acknowledged_at',r.acknowledged_at,'fee_cents',line.fee_cents)
      order by r.sent_at))
  from private.prephub_partner_invoices i
  join private.prephub_referral_partners p on p.key=i.partner
  join private.prephub_partner_invoice_lines line on line.invoice_id=i.id
  join private.prephub_partner_referrals r on r.id=line.referral_id
  join public.prephub_leads l on l.id=r.lead_id
  group by i.id,p.name order by i.week_start desc,p.name;
$$;

create function public.prephub_pending_partner_alerts() returns setof jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('event_key',event_key,'kind',kind,'source','PREPHUB partner referrals',
    'summary',summary,'next_step',next_step)
  from private.prephub_partner_owner_events where reported_at is null order by created_at limit 20;
$$;

create function public.prephub_finish_partner_alert(p_event_key text) returns void
language sql security definer set search_path='' as $$
  update private.prephub_partner_owner_events set reported_at=now()
  where event_key=p_event_key and reported_at is null;
$$;

revoke execute on function public.prephub_accept_sweep_partner_consent(uuid,uuid,text),
  public.prephub_claim_partner_dispatch(), public.prephub_claim_partner_reminder(), public.prephub_finish_partner_dispatch(uuid,text,text),
  public.prephub_ack_partner_referral(text,text,text,uuid), public.prephub_build_partner_invoices(),
  public.prephub_partner_invoice_review(), public.prephub_pending_partner_alerts(),
  public.prephub_finish_partner_alert(text) from public,anon,authenticated;
grant execute on function public.prephub_accept_sweep_partner_consent(uuid,uuid,text),
  public.prephub_claim_partner_dispatch(), public.prephub_claim_partner_reminder(), public.prephub_finish_partner_dispatch(uuid,text,text),
  public.prephub_ack_partner_referral(text,text,text,uuid), public.prephub_build_partner_invoices(),
  public.prephub_partner_invoice_review(), public.prephub_pending_partner_alerts(),
  public.prephub_finish_partner_alert(text) to service_role;

create function public.prephub_review_partner_invoice(p_invoice uuid,p_action text,p_due date default null)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_action='record_issued' then
    update private.prephub_partner_invoices i set issued_at=now(),due_on=p_due
    where i.id=p_invoice and i.issued_at is null and p_due is not null
      and exists (select 1 from private.prephub_partner_invoice_lines l where l.invoice_id=i.id)
      and not exists (select 1 from private.prephub_partner_invoice_lines l where l.invoice_id=i.id and l.fee_cents is null);
    return found;
  elsif p_action='record_paid' then
    update private.prephub_partner_invoices set paid_at=now()
    where id=p_invoice and issued_at is not null and paid_at is null;
    return found;
  end if;
  return false;
end;
$$;
revoke execute on function public.prephub_review_partner_invoice(uuid,text,date) from public,anon,authenticated;
grant execute on function public.prephub_review_partner_invoice(uuid,text,date) to service_role;

select cron.schedule('prephub-partner-referrals-worker','* * * * *',$worker$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='prephub_partner_worker_url' limit 1),
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',s.decrypted_secret),
    body:='{}'::jsonb,timeout_milliseconds:=25000
  )
  from vault.decrypted_secrets s where s.name='prephub_partner_worker_secret'
    and exists (select 1 from vault.decrypted_secrets where name='prephub_partner_worker_url');
$worker$);
