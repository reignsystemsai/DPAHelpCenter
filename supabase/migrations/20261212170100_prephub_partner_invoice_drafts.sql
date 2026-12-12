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

insert into private.prephub_referral_partners (key,name,service) values
  ('phil','Phil','Credit repair'),
  ('alpha','Alpha','Tradeline assessment');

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

do $$
declare relation text;
begin
  foreach relation in array array[
    'prephub_referral_partners','prephub_partner_consents','prephub_partner_referrals',
    'prephub_partner_invoices','prephub_partner_invoice_lines'
  ] loop
    execute format('alter table private.%I enable row level security',relation);
    execute format('revoke all on private.%I from public, anon, authenticated',relation);
  end loop;
end $$;

create function private.prephub_build_partner_invoices()
returns void language plpgsql security definer set search_path='' as $$
declare
  current_week date := date_trunc('week',now() at time zone 'America/New_York')::date;
begin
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
    order by i.id, r.id
    for update of i
    on conflict (referral_id) do update set fee_cents=coalesce(private.prephub_partner_invoice_lines.fee_cents,excluded.fee_cents);

  if pg_catalog.to_regclass('public.doug_business_alerts') is not null then
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
      select 'partner-invoice-unpaid:'||i.id,'blocked','PREPHUB partner invoices',
        p.name||' has an overdue referral invoice.','Review the invoice in the partner ledger.','logged'
      from private.prephub_partner_invoices i
      join private.prephub_referral_partners p on p.key=i.partner
      where i.issued_at is not null and i.paid_at is null
        and i.due_on<(now() at time zone 'America/New_York')::date
      on conflict (event_key) do nothing;
  end if;
end;
$$;

revoke execute on function private.prephub_build_partner_invoices() from public, anon, authenticated;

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
  where exists (select 1 from public.manager_members m where m.user_id=auth.uid() and m.active and m.role='owner')
  group by i.id,p.name order by i.week_start desc,p.name;
$$;

create function public.prephub_review_partner_invoice(p_invoice uuid,p_action text,p_due date default null)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not exists (select 1 from public.manager_members m where m.user_id=auth.uid() and m.active and m.role='owner') then
    return false;
  end if;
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
grant execute on function public.prephub_review_partner_invoice(uuid,text,date) to authenticated;

revoke execute on function public.prephub_partner_invoice_review() from public, anon, authenticated;
grant execute on function public.prephub_partner_invoice_review() to authenticated;

-- A daily database-only run closes Eastern billing weeks and logs overdue invoices.
select cron.schedule('prephub-partner-invoice-drafts','0 8 * * *',
  'select private.prephub_build_partner_invoices()');
