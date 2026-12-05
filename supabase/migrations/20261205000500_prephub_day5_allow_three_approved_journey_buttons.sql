create or replace function public.prephub_mint_journey_link(
  p_lead uuid, p_actions jsonb, p_expires_at timestamptz default now()+interval '7 days'
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare token text;
begin
  if jsonb_typeof(p_actions) is distinct from 'array'
    or p_expires_at is null or p_expires_at <= now() or p_expires_at > now()+interval '7 days' then
    raise exception 'Invalid journey link inputs';
  end if;
  if jsonb_array_length(p_actions) not between 1 and 3 then
    raise exception 'Expected one to three journey actions';
  end if;
  if exists (
    select from jsonb_array_elements(p_actions) as a(item)
    where jsonb_typeof(item) is distinct from 'object'
      or jsonb_typeof(item->'url') is distinct from 'string'
      or jsonb_typeof(item->'action') is distinct from 'string'
      or not private.prephub_journey_destination_allowed(item->>'action', item->>'url')
      or item is distinct from jsonb_build_object('action', item->>'action', 'url', item->>'url')
  ) or (
    select count(distinct item->>'action') from jsonb_array_elements(p_actions) as a(item)
  ) <> jsonb_array_length(p_actions) then
    raise exception 'Invalid journey destination';
  end if;
  if not exists (
    select from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    where l.id=p_lead and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  ) then raise exception 'Journey lead unavailable'; end if;
  token := translate(rtrim(encode(extensions.gen_random_bytes(16),'base64'),'='),'+/','-_');
  insert into private.prephub_journey_links(token_hash, lead_id, actions, signing_key, expires_at)
  values(extensions.digest(token,'sha256'), p_lead, p_actions, extensions.gen_random_bytes(32), p_expires_at);
  return token;
end;
$$;

