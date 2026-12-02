create function public.prephub_resend_event_secret() returns text language sql stable security definer set search_path='' as $$
select decrypted_secret from vault.decrypted_secrets where name='prephub_resend_event_signing' limit 1
$$;
revoke all on function public.prephub_resend_event_secret() from public,anon,authenticated;
grant execute on function public.prephub_resend_event_secret() to service_role;

create function public.prephub_store_resend_event_secret(p_secret text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_secret !~ '^whsec_[A-Za-z0-9+/=]{16,200}$' then raise exception 'Invalid secret format'; end if;
  perform pg_advisory_xact_lock(726403892);
  if exists(select 1 from vault.secrets where name='prephub_resend_event_signing') then raise exception 'Signing secret already installed'; end if;
  perform vault.create_secret(p_secret,'prephub_resend_event_signing');
end;
$$;
revoke all on function public.prephub_store_resend_event_secret(text) from public,anon,authenticated;
grant execute on function public.prephub_store_resend_event_secret(text) to service_role;
