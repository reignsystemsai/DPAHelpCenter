create or replace function public.doug_helix_lifestyle_bridge(
  p_key text, p_event text default null, p_request text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{43}$' or not exists (
    select 1 from vault.decrypted_secrets
    where name = 'helix_lifestyle_bridge_key'
      and sha256(convert_to(decrypted_secret, 'UTF8')) = sha256(convert_to(p_key, 'UTF8'))
  ) then
    return jsonb_build_object('allowed', false);
  end if;
  if p_event is null and p_request is null then
    return jsonb_build_object('allowed', true, 'result', public.doug_helix_commands());
  end if;
  if p_request ~* '^[[:space:]]*agents[[:space:]]+report[.!?]*[[:space:]]*$' then
    return jsonb_build_object('allowed', true, 'result', jsonb_build_object(
      'report', public.doug_helix_agents_report()
    ));
  end if;
  return jsonb_build_object('allowed', true, 'result', public.doug_helix_enqueue('lifestyle', p_event, p_request));
end;
$$;
