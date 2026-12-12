-- #294. Server-only PREPHUB status for Dot and authenticated Instagram linking.
create table private.dot_prephub_links (
  contact_id text primary key check (contact_id ~ '^[0-9]{1,30}$'),
  is_test boolean not null,
  email text,
  token uuid unique,
  expires_at timestamptz,
  lead_id uuid unique references public.prephub_leads(id) on delete cascade,
  check ((lead_id is null and email is not null and token is not null and expires_at is not null)
    or (lead_id is not null and email is null and token is null and expires_at is null))
);
alter table private.dot_prephub_links enable row level security;
revoke all on private.dot_prephub_links from public, anon, authenticated;

create function private.dot_prephub_test_lead(l public.prephub_leads)
returns boolean language sql immutable set search_path = '' as $$
  select l.lead_id like 'DPA-MC-TEST-%'
    or coalesce(l.assessment#>>'{manychat,is_test}' = 'true', false)
    or coalesce(l.assessment#>>'{test_cohort,is_test}' = 'true', false)
    or coalesce(l.assessment->>'owner_test' = 'true', false);
$$;

create function private.dot_prephub_linked_lead(p_contact text, p_is_test boolean)
returns uuid language sql stable set search_path = '' as $$
  with candidates as (
    select l.id
    from public.prephub_leads l
    left join public.lead_operations o on o.lead_id = l.id
    left join private.dot_prephub_links b on b.lead_id = l.id
    where private.dot_prephub_test_lead(l) = p_is_test
      and (l.assessment#>>'{manychat,manychat_contact_id}' = p_contact
        or (b.contact_id = p_contact and b.is_test = p_is_test))
      and (b.contact_id is null or b.contact_id = p_contact)
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  )
  select case when count(*) = 1 then (array_agg(id))[1] end from candidates;
$$;

create function private.dot_prephub_snapshot(p_lead uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'readiness_score', l.current_readiness_score,
    'areas', (
      select jsonb_object_agg(k, case w.content#>>array['credit_inputs','prepHubReadiness','sections',k]
        when '25' then 'done' when '0' then 'missing' else 'unknown' end)
      from unnest(array['credit','income','employment','taxes']) as area(k)
    ),
    'plan_requested', case when l.credit_plan_request->>'plan_key' in ('self','review','full','sweep')
      then l.credit_plan_request->>'plan_key' end,
    'last_login', u.last_sign_in_at,
    'last_daisy_call', (
      select jsonb_build_object('status', c.status, 'at', c.occurred_at)
      from public.lead_communications c
      where c.lead_id = l.id and c.channel = 'call' and c.template_key like 'daisy%'
      order by c.occurred_at desc limit 1
    )
  )
  from public.prephub_leads l
  left join public.prephub_credit_workbooks w on w.lead_id = l.id
  left join auth.users u on u.id = l.user_id
  where l.id = p_lead;
$$;

create function public.get_prephub_status(p_contact text, p_is_test boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.dot_prephub_snapshot(private.dot_prephub_linked_lead(p_contact, p_is_test));
$$;

create function public.dot_request_prephub_link(p_contact text, p_is_test boolean, p_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  token_id uuid;
  normalized text := lower(btrim(p_email));
begin
  if normalized is null or length(normalized) > 254
      or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      or private.dot_prephub_linked_lead(p_contact, p_is_test) is not null then
    return null;
  end if;
  -- Create the same response regardless of whether an account with this email exists.
  insert into private.dot_prephub_links as link (contact_id, is_test, email, token, expires_at)
    values (p_contact, p_is_test, normalized, gen_random_uuid(), now() + interval '24 hours')
  on conflict (contact_id) do update set
    email = excluded.email,
    token = case when link.expires_at > now() then link.token else excluded.token end,
    expires_at = case when link.expires_at > now() then link.expires_at else excluded.expires_at end
  where link.lead_id is null and link.is_test = p_is_test
    and (link.expires_at <= now() or link.email = excluded.email)
  returning token into token_id;
  return token_id;
end;
$$;

create function public.dot_confirm_prephub_link(p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  challenge private.dot_prephub_links;
  matched uuid[];
begin
  if auth.uid() is null then return false; end if;
  perform pg_advisory_xact_lock(24560, 1793);
  select * into challenge from private.dot_prephub_links
    where token = p_token and expires_at > now() for update;
  if not found then return false; end if;

  select array_agg(l.id) into matched
  from public.prephub_leads l
  join auth.users u on u.id = l.user_id
  left join public.lead_operations o on o.lead_id = l.id
  where l.user_id = auth.uid() and u.email_confirmed_at is not null
    and lower(btrim(l.email)) = challenge.email and lower(btrim(u.email)) = challenge.email
    and private.dot_prephub_test_lead(l) = challenge.is_test
    and o.archived_at is null and o.deleted_at is null and o.purging_at is null;
  if coalesce(cardinality(matched), 0) <> 1 then return false; end if;
  if exists (
    select 1 from public.prephub_leads l
    where (l.assessment#>>'{manychat,manychat_contact_id}' = challenge.contact_id and l.id <> matched[1])
       or (l.id = matched[1] and l.assessment#>>'{manychat,manychat_contact_id}' is not null
         and l.assessment#>>'{manychat,manychat_contact_id}' <> challenge.contact_id)
  ) or exists (
    select 1 from private.dot_prephub_links other where other.lead_id = matched[1]
  ) then return false; end if;
  update private.dot_prephub_links
    set lead_id = matched[1], email = null, token = null, expires_at = null
    where contact_id = challenge.contact_id;
  return true;
end;
$$;

revoke execute on function private.dot_prephub_test_lead(public.prephub_leads),
  private.dot_prephub_linked_lead(text,boolean), private.dot_prephub_snapshot(uuid),
  public.get_prephub_status(text,boolean), public.dot_request_prephub_link(text,boolean,text),
  public.dot_confirm_prephub_link(uuid) from public, anon, authenticated;
grant execute on function public.get_prephub_status(text,boolean),
  public.dot_request_prephub_link(text,boolean,text) to service_role;
grant execute on function public.dot_confirm_prephub_link(uuid) to authenticated;

-- Add compact Dot notes to the same lead timeline Daisy uses. Do not copy raw DMs.
create function private.dot_prephub_timeline()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  linked uuid;
  test_mode boolean;
begin
  test_mode := case new.fields->>'dot_status_test_mode' when 'true' then true when 'false' then false else null end;
  if test_mode is null or new.revision <= old.revision
      or jsonb_array_length(new.history) <= jsonb_array_length(old.history)
      or new.history->-1->>'role' <> 'assistant' then return new; end if;
  linked := private.dot_prephub_linked_lead(new.contact_id, test_mode);
  if linked is not null then
    insert into public.lead_notes (lead_id, body)
    values (linked, concat('Dot Instagram DM · ', replace(new.conversation_stage,'_',' '),
        case new.fields->>'dot_status_note'
          when 'readiness' then ' · Shared saved PREPHUB readiness and next step'
          when 'call' then ' · Used recent Daisy call activity to guide the next step'
          else ' · Prepared an Instagram reply' end));
  end if;
  return new;
end;
$$;
revoke execute on function private.dot_prephub_timeline() from public, anon, authenticated;
create trigger dot_prephub_timeline after update on public.prephub_dot_ig_agent_thread
for each row execute function private.dot_prephub_timeline();
