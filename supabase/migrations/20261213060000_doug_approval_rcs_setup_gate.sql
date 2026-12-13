-- A temporary Vault secret authorizes account-level RCS provisioning for this sender.
create function public.doug_approval_rcs_setup_allowed(p_key_hash text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name='doug_approval_rcs_setup_key'
      and created_at>now()-interval '20 minutes'
      and encode(sha256(convert_to(decrypted_secret,'UTF8')),'hex')=p_key_hash
  );
$$;
revoke execute on function public.doug_approval_rcs_setup_allowed(text) from public,anon,authenticated;
grant execute on function public.doug_approval_rcs_setup_allowed(text) to service_role;
