create function public.prephub_live_email_first_name(p_delivery uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce(l.first_name,'') from private.prephub_live_deliveries d
  join public.prephub_leads l on l.id=d.lead_id where d.id=p_delivery and d.channel='email'
$$;
revoke all on function public.prephub_live_email_first_name(uuid) from public,anon,authenticated;
grant execute on function public.prephub_live_email_first_name(uuid) to service_role;
