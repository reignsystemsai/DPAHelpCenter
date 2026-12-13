create function public.lifestyle_agents_verification_feed(p_token text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select case when p_token ~ '^[0-9a-f]{64}$' and exists (
    select 1 from vault.decrypted_secrets
    where name = 'lifestyle_agents_live_verification'
      and created_at > now() - interval '24 hours'
      and sha256(convert_to(decrypted_secret,'UTF8')) = sha256(convert_to(p_token,'UTF8'))
  ) then public.lifestyle_agents_owner_feed() end;
$$;
revoke all on function public.lifestyle_agents_verification_feed(text) from public, anon, authenticated;
grant execute on function public.lifestyle_agents_verification_feed(text) to service_role;

create function private.lifestyle_agents_verify_live()
returns bigint
language sql
set search_path = ''
as $$
  select net.http_get(
    url := 'https://lifestylesix.com/api/internal/agents-verification',
    headers := jsonb_build_object('Authorization','Bearer ' || decrypted_secret),
    timeout_milliseconds := 20000
  )
  from vault.decrypted_secrets
  where name = 'lifestyle_agents_live_verification'
    and created_at > now() - interval '24 hours';
$$;
revoke all on function private.lifestyle_agents_verify_live() from public, anon, authenticated, service_role;
