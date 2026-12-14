-- Vault-backed configuration for the single approved Instagram review contact.
-- The draft webhook validates the digest before running a lookup.
create function public.instagram_dm_backbone_pilot_config()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select decrypted_secret::jsonb from vault.decrypted_secrets
  where name = 'prephub_instagram_draft_pilot'
$$;
revoke all on function public.instagram_dm_backbone_pilot_config() from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_pilot_config() to service_role;
