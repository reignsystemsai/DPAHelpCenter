-- Allow authenticated Helix owner text intake from Twilio SMS and MMS.
CREATE OR REPLACE FUNCTION public.doug_helix_enqueue(p_source text, p_event text, p_request text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t private.doug_worker_tickets;
  request_text text := btrim(p_request);
  created boolean;
begin
  if request_text is null or char_length(request_text) not between 1 and 2000
    or (p_source = 'sms' and upper(request_text) ~ '^(YES|NO|STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT|HELP|INFO|START|UNSTOP)([[:space:]]|$)')
    or not coalesce(
      (p_source = 'sms' and p_event ~ '^(SM|MM)[0-9A-Fa-f]{32}) or
      (p_source = 'lifestyle' and p_event ~ '^helix:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'), false)
  then
    raise exception 'Invalid Helix command' using errcode = '22023';
  end if;

  insert into private.doug_worker_tickets(source, source_event, lane, request)
  values (p_source, p_event, 'gate', request_text)
  on conflict (source, source_event) do nothing returning * into t;
  created := found;
  if not created then
    select * into strict t from private.doug_worker_tickets where source = p_source and source_event = p_event;
    if t.request is distinct from request_text then
      raise exception 'Command ID is already in use' using errcode = '23505';
    end if;
  end if;
  return jsonb_build_object('id', t.id, 'created', created, 'state', t.state, 'request', t.request);
end;
$function$
) or
      (p_source = 'lifestyle' and p_event ~ '^helix:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'), false)
  then
    raise exception 'Invalid Helix command' using errcode = '22023';
  end if;

  insert into private.doug_worker_tickets(source, source_event, lane, request)
  values (p_source, p_event, 'gate', request_text)
  on conflict (source, source_event) do nothing returning * into t;
  created := found;
  if not created then
    select * into strict t from private.doug_worker_tickets where source = p_source and source_event = p_event;
    if t.request is distinct from request_text then
      raise exception 'Command ID is already in use' using errcode = '23505';
    end if;
  end if;
  return jsonb_build_object('id', t.id, 'created', created, 'state', t.state, 'request', t.request);
end;
$function$;
