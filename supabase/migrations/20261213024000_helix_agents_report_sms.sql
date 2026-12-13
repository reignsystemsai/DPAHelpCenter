create table private.doug_helix_agents_report_sms_receipts (
  provider_sid text primary key check (provider_sid ~ '^SM[0-9A-F]{32}$'),
  received_at timestamptz not null default now()
);
alter table private.doug_helix_agents_report_sms_receipts enable row level security;
revoke all on table private.doug_helix_agents_report_sms_receipts from public, anon, authenticated, service_role;

create function public.doug_helix_agents_report_sms(p_sid text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_sid is null or p_sid !~* '^SM[0-9a-f]{32}$' or not public.prephub_audit_owner_sms_allowed() then
    return null;
  end if;
  insert into private.doug_helix_agents_report_sms_receipts(provider_sid) values (upper(p_sid))
  on conflict do nothing;
  if not found then return null; end if;
  return public.doug_helix_agents_report();
end;
$$;
revoke all on function public.doug_helix_agents_report_sms(text) from public, anon, authenticated;
grant execute on function public.doug_helix_agents_report_sms(text) to service_role;
notify pgrst, 'reload schema';
