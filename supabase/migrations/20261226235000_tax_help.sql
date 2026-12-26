-- "Help me file my taxes": one tap in the email saves the request, the Manager shows it, and the tax emails pause for 30 days.
create table private.tax_help_requests (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  requested_at timestamptz not null default now()
);
alter table private.tax_help_requests enable row level security;
revoke all on private.tax_help_requests from public, anon, authenticated;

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
      values('tax-help:'||target||':'||to_char(now(),'YYYYMMDD'),'hot_lead','Taxes',left(who||' asked for help filing their taxes.',240),'Open Taxes in the Manager and connect them with a tax professional.','logged')
      on conflict (event_key) do nothing;
    insert into private.tax_help_requests as r(lead_id) values(target)
    on conflict (lead_id) do update set requested_at=case when r.requested_at < now()-interval '30 days' then now() else r.requested_at end;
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
  return coalesce((select jsonb_object_agg(r.lead_id, r.requested_at) from private.tax_help_requests r), '{}'::jsonb);
end $$;
revoke all on function public.manager_tax_help() from public, anon;
grant execute on function public.manager_tax_help() to authenticated;

create function public.prephub_tax_help_open(p_lead uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists(select from private.tax_help_requests r where r.lead_id=p_lead and r.requested_at > now()-interval '30 days');
$$;
revoke all on function public.prephub_tax_help_open(uuid) from public, anon, authenticated;
grant execute on function public.prephub_tax_help_open(uuid) to service_role;
