create or replace function public.prephub_sms_config() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'service',(select decrypted_secret from vault.decrypted_secrets where name='TWILIO_MESSAGING_SERVICE_SID' limit 1),
    'worker',(select decrypted_secret from vault.decrypted_secrets where name='prephub_autopilot_worker' limit 1),
    'account',(select decrypted_secret from vault.decrypted_secrets where name='PREPHUB_TWILIO_ACCOUNT_SID' limit 1)
  );
$$;
revoke all on function public.prephub_sms_config() from public, anon, authenticated;
grant execute on function public.prephub_sms_config() to service_role;
