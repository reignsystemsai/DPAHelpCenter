alter table private.doug_worker_tickets add column helix_sms_claimed_at timestamptz;

create function public.doug_helix_enqueue(p_source text, p_event text, p_request text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t private.doug_worker_tickets;
  request_text text := btrim(p_request);
  created boolean;
begin
  if request_text is null or char_length(request_text) not between 1 and 2000
    or (p_source = 'sms' and upper(request_text) ~ '^(YES|NO|STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT|HELP|INFO|START|UNSTOP)([[:space:]]|$)')
    or not coalesce(
      (p_source = 'sms' and p_event ~ '^SM[0-9A-Fa-f]{32}$') or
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
$$;

create function public.doug_helix_commands()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(t order by t.created_at desc), '[]'::jsonb)
  from (
    select id, source, request, state, progress, created_at, updated_at
    from private.doug_worker_tickets
    where source = 'sms' or (source = 'lifestyle' and source_event like 'helix:%')
    order by created_at desc limit 30
  ) t;
$$;

create function public.doug_helix_claim_confirmation(p_id uuid)
returns text language sql security definer set search_path = '' as $$
  update private.doug_worker_tickets
  set helix_sms_claimed_at = statement_timestamp()
  where id = p_id and source = 'lifestyle' and source_event like 'helix:%'
    and helix_sms_claimed_at is null and created_at > now() - interval '20 minutes'
    and public.prephub_audit_owner_sms_allowed()
  returning request;
$$;

revoke execute on function public.doug_helix_enqueue(text,text,text), public.doug_helix_commands(),
  public.doug_helix_claim_confirmation(uuid) from public, anon, authenticated;
grant execute on function public.doug_helix_enqueue(text,text,text), public.doug_helix_commands(),
  public.doug_helix_claim_confirmation(uuid) to service_role;
