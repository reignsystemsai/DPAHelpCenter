-- The 100% ready welcome text follows its email right away instead of waiting for the half-hour run.
-- It only starts the regular planner and text worker early, so permission, STOP, quiet hours and one-time sending all still apply.
create or replace function public.dpa_welcome_text_now(p_lead uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r jsonb;
begin
  if not exists(select from private.prephub_dpa_journey_release where singleton) then return '{"released":false}'::jsonb; end if;
  r := public.prephub_plan_dpa_journey(p_lead);
  if coalesce((r->>'sms_queued')::integer,0) > 0 and exists(select from private.prephub_sms_release where activated_at is not null) then
    perform net.http_post(
      url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-sms?action=work',
      headers := jsonb_build_object('Content-Type','application/json','x-prephub-sms-key',(select decrypted_secret from vault.decrypted_secrets where name='prephub_autopilot_worker' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 55000);
  end if;
  return r;
end $$;
revoke all on function public.dpa_welcome_text_now(uuid) from public, anon, authenticated;
grant execute on function public.dpa_welcome_text_now(uuid) to service_role;
