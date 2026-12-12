create or replace function public.dot_link_pilot_prephub(p_contact text, p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  normalized text := lower(btrim(p_email));
  matches uuid[];
  chosen uuid;
  existing uuid;
begin
  if p_contact is null or p_contact not in ('391446899','1410084545')
     or normalized is null or length(normalized) > 254
     or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then return null; end if;
  perform pg_advisory_xact_lock(24560, 1793);
  select array_agg(l.id) into matches
  from public.prephub_leads l
  left join public.lead_operations o on o.lead_id = l.id
  where lower(btrim(l.email)) = normalized
    and o.archived_at is null and o.deleted_at is null and o.purging_at is null;
  if coalesce(cardinality(matches),0) = 0 then return null; end if;

  existing := private.dot_prephub_linked_lead(p_contact, true);
  if existing is null then existing := private.dot_prephub_linked_lead(p_contact, false); end if;
  if existing is not null then
    if existing = any(matches) then return private.dot_prephub_snapshot(existing); end if;
    return null;
  end if;

  if cardinality(matches) > 1 then
    -- Owner testing creates duplicate assessments. Use a single claimed owner workbook
    -- only when every active duplicate was explicitly marked as an owner test.
    if exists (select 1 from public.prephub_leads l where l.id = any(matches)
      and l.assessment->>'owner_test' is distinct from 'true') then return null; end if;
    select array_agg(l.id) into matches
    from public.prephub_leads l
    join auth.users u on u.id = l.user_id
    join public.prephub_credit_workbooks w on w.lead_id = l.id and w.user_id = l.user_id
    where l.id = any(matches) and l.claimed_at is not null and u.email_confirmed_at is not null
      and lower(btrim(u.email)) = normalized
      and jsonb_typeof(w.content#>'{credit_inputs,prepHubReadiness,sections}') = 'object';
    if coalesce(cardinality(matches),0) <> 1 then return null; end if;
  end if;
  chosen := matches[1];
  if not exists (
    select 1 from public.prephub_leads l where l.id = chosen
      and private.dot_prephub_test_lead(l)
      and (l.assessment#>>'{manychat,manychat_contact_id}' is null
        or l.assessment#>>'{manychat,manychat_contact_id}' = p_contact)
  ) then return null; end if;
  if exists (
    select 1 from public.prephub_leads l
    where l.assessment#>>'{manychat,manychat_contact_id}' = p_contact
  ) then return null; end if;
  insert into private.dot_prephub_links (contact_id,is_test,lead_id)
    values (p_contact,true,chosen) on conflict do nothing;
  if private.dot_prephub_linked_lead(p_contact,true) = chosen then
    return private.dot_prephub_snapshot(chosen);
  end if;
  return null;
end;
$$;

