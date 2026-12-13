create function public.prephub_contacts_notice_key_allowed(p_key text)
returns boolean language sql stable security definer set search_path='' as $$
  select p_key ~ '^[A-Za-z0-9_-]{43}$' and exists (
    select 1 from vault.decrypted_secrets
    where name='lifestyle_google_contacts_sync_key'
      and sha256(convert_to(decrypted_secret,'UTF8'))=sha256(convert_to(p_key,'UTF8'))
  )
$$;
revoke execute on function public.prephub_contacts_notice_key_allowed(text) from public,anon,authenticated;
grant execute on function public.prephub_contacts_notice_key_allowed(text) to service_role;
