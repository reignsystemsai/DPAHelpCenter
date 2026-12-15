-- Report open stalls through the existing authenticated Lifestyle 6 Helix bridge.
CREATE OR REPLACE FUNCTION public.doug_helix_lifestyle_bridge(p_key text, p_event text DEFAULT NULL::text, p_request text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if p_request ~* '^[[:space:]]*(who[''’]?s[[:space:]]+stalled|stall[[:space:]]+report)[.!?]*[[:space:]]*$' then
    return jsonb_build_object(
      'allowed', true,
      'result', jsonb_build_object('report', (
        select case
          when count(*) = 0 then 'No open stalls, sir.'
          else format('%s open stall%s, sir.%s%s',
            count(*), case when count(*) = 1 then '' else 's' end, chr(10),
            string_agg(
              format('%s %s: %s (%s min)', site, label, title, minutes),
              chr(10) order by position
            ) filter (where position <= 8)
          )
        end
        from (
          select site, left(regexp_replace(label, '[[:cntrl:]]', ' ', 'g'), 60) as label,
            left(regexp_replace(title, '[[:cntrl:]]', ' ', 'g'), 100) as title,
            greatest(0, floor(extract(epoch from (now() - opened_at)) / 60)) as minutes,
            row_number() over (order by opened_at, id) as position
          from private.stall_watch_events
          where cleared_at is null
        ) as open_stalls
      ))
    );
  end if;
  if p_request ~* '^[[:space:]]*agents[[:space:]]+report[.!?]*[[:space:]]*$' then
    return jsonb_build_object('allowed', true, 'result', jsonb_build_object(
      'report', public.doug_helix_agents_report()
    ));
  end if;
  return jsonb_build_object('allowed', true, 'result', public.doug_helix_enqueue('lifestyle', p_event, p_request));
end;
$function$;
