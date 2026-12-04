create table private.prephub_journey_links (
  token_hash bytea primary key,
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  actions jsonb not null,
  signing_key bytea not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table private.prephub_journey_clicks (
  token_hash bytea not null references private.prephub_journey_links(token_hash) on delete cascade,
  action text not null check (action in ('workshop', 'application', 'reel')),
  clicked_at timestamptz not null default now(),
  primary key (token_hash, action)
);
alter table private.prephub_journey_links enable row level security;
alter table private.prephub_journey_clicks enable row level security;
revoke all on private.prephub_journey_links, private.prephub_journey_clicks from public, anon, authenticated, service_role;

create function private.prephub_journey_destination_allowed(p_action text, p_url text)
returns boolean
language sql immutable set search_path = ''
as $$
  with patterns as (
    select '[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}' as uuid,
      'https://www[.]dpahelpcenter[.]com' as site,
      '/webinar/0016b202-fa65-4d48-ba26-7dbbc2344bde' as webinar
  )
  select coalesce(case p_action
    when 'workshop' then p_url ~ ('^'||site||'(/prephub/video[.]html#'||uuid||'|'||webinar||'(#room='||uuid||')?)$')
    when 'application' then p_url ~ ('^'||site||'(/application/|/prephub/open[.]html'||
      '([?](ref='||uuid||'(&touch='||uuid||')?|touch='||uuid||'(&ref='||uuid||')?))?#'||uuid||')$')
    when 'reel' then p_url = 'https://www.instagram.com/reel/Dgb3AwNxzg7/'
    else false end,false)
  from patterns
$$;

create function public.prephub_mint_journey_link(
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
  if jsonb_array_length(p_actions) not between 1 and 2 then
    raise exception 'Expected one or two journey actions';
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

create function public.prephub_resolve_journey_link(p_token text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare journey private.prephub_journey_links%rowtype;
  challenge_body text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{22}$' then return null; end if;
  select l.* into journey
    from private.prephub_journey_links l
    left join public.lead_operations o on o.lead_id=l.lead_id
    where l.token_hash=extensions.digest(p_token,'sha256') and l.expires_at>now()
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null;
  if not found then return null; end if;
  challenge_body:=encode(extensions.gen_random_bytes(16),'hex')||'.'||
    floor(extract(epoch from least(journey.expires_at,now()+interval '30 minutes')))::bigint;
  return jsonb_build_object(
    'actions',(select jsonb_agg(a.item->>'action' order by a.ord)
      from jsonb_array_elements(journey.actions) with ordinality as a(item,ord)),
    'challenge',challenge_body||'.'||encode(extensions.hmac(convert_to(challenge_body,'UTF8'),journey.signing_key,'sha256'),'hex')
  );
end;
$$;

create function public.prephub_click_journey_link(p_token text, p_action text, p_challenge text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare journey private.prephub_journey_links%rowtype;
  challenge_body text;
  destination text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{22}$'
    or p_action is null or p_action not in ('workshop','application','reel')
    or p_challenge is null or p_challenge !~ '^[0-9a-f]{32}[.][0-9]{10}[.][0-9a-f]{64}$'
  then return null; end if;
  if split_part(p_challenge,'.',2)::bigint <= extract(epoch from now()) then return null; end if;
  select l.* into journey
    from private.prephub_journey_links l
    left join public.lead_operations o on o.lead_id=l.lead_id
    where l.token_hash=extensions.digest(p_token,'sha256') and l.expires_at>now()
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null;
  if not found then return null; end if;
  challenge_body:=split_part(p_challenge,'.',1)||'.'||split_part(p_challenge,'.',2);
  if split_part(p_challenge,'.',3) <> encode(
    extensions.hmac(convert_to(challenge_body,'UTF8'),journey.signing_key,'sha256'),'hex'
  ) then return null; end if;
  select a.item->>'url' into destination from jsonb_array_elements(journey.actions) as a(item)
    where a.item->>'action'=p_action;
  if not private.prephub_journey_destination_allowed(p_action,destination) then return null; end if;
  insert into private.prephub_journey_clicks(token_hash,action) values(journey.token_hash,p_action)
    on conflict(token_hash,action) do nothing;
  return destination;
end;
$$;

revoke all on function private.prephub_journey_destination_allowed(text,text) from public,anon,authenticated,service_role;
revoke all on function public.prephub_mint_journey_link(uuid,jsonb,timestamptz) from public,anon,authenticated;
revoke all on function public.prephub_resolve_journey_link(text) from public,anon,authenticated;
revoke all on function public.prephub_click_journey_link(text,text,text) from public,anon,authenticated;
grant execute on function public.prephub_mint_journey_link(uuid,jsonb,timestamptz) to service_role;
grant execute on function public.prephub_resolve_journey_link(text) to service_role;
grant execute on function public.prephub_click_journey_link(text,text,text) to service_role;
