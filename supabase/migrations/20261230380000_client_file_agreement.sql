-- For a client's file in the Manager: what they agreed to, and where they are in the application. Reads only.
create function public.manager_client_say(p_lead uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return (select jsonb_strip_nulls(jsonb_build_object(
      'call', case when h.halted then 'stopped' when c.agreed and c.how in ('checkbox','button') then 'yes' when c.agreed then 'terms' when not c.agreed then 'no' end,
      'text', case when h.halted then 'stopped' when t.agreed then 'yes' when not t.agreed then 'no' end,
      'email', case when exists (select 1 from public.prephub_email_suppressions s where s.email = lower(l.email)) then 'stopped' when e.agreed then 'yes' when not e.agreed then 'no' end,
      'app', case when a.submitted_at is not null then 'Submitted' when a.lead_id is not null then coalesce('Stopped on ' || nullif(private.application_page(a.current_step),''), 'Started, not submitted') end))
    from public.prephub_leads l
      cross join lateral (select coalesce(public.ws_sms_stopped(l.phone), false) or exists (select 1 from public.prephub_phone_suppressions s where s.phone = private.prephub_e164(l.phone)) halted) h
      left join public.prephub_applications a on a.lead_id = l.id
      left join lateral (select p.agreed, p.how from public.dpa_permissions p where p.lead_id = l.id and p.channel = 'ai_call' order by p.agreed_at desc limit 1) c on true
      left join lateral (select p.agreed from public.dpa_permissions p where p.lead_id = l.id and p.channel = 'text' order by p.agreed_at desc limit 1) t on true
      left join lateral (select p.agreed from public.dpa_permissions p where p.lead_id = l.id and p.channel = 'email' order by p.agreed_at desc limit 1) e on true
    where l.id = p_lead);
end $$;
revoke all on function public.manager_client_say(uuid) from public, anon;
grant execute on function public.manager_client_say(uuid) to authenticated;
