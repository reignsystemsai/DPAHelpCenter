create function public.dot_lookup_linked_pilot_prephub(p_contact text, p_kind text, p_value text)
returns jsonb
language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object('readiness_score', s.value->'readiness_score', 'areas', s.value->'areas')
  from private.dot_prephub_links d
  join public.prephub_leads l on l.id = d.lead_id
  join public.prephub_credit_workbooks w on w.lead_id = l.id
  left join public.lead_operations o on o.lead_id = l.id
  cross join lateral (select private.dot_prephub_snapshot(l.id) as value) s
  where p_contact in ('391446899', '1410084545') and d.contact_id = p_contact and d.is_test
    and private.dot_prephub_test_lead(l)
    and coalesce(l.assessment#>>'{manychat,manychat_contact_id}', p_contact) = p_contact
    and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    and l.current_readiness_score between 0 and 100
    and jsonb_typeof(w.content#>'{credit_inputs,prepHubReadiness,sections}') = 'object'
    and case p_kind
      when 'email' then lower(btrim(l.email)) = lower(btrim(p_value))
      when 'phone' then length(p_value) = 10 and regexp_replace(regexp_replace(l.phone, '[^0-9]', '', 'g'), '^1([0-9]{10})$', '\1') = p_value
      when 'lead_id' then upper(btrim(l.lead_id)) = upper(btrim(p_value))
      else false
    end
  order by l.updated_at desc, l.id
  limit 1
$$;
revoke all on function public.dot_lookup_linked_pilot_prephub(text,text,text) from public, anon, authenticated;
grant execute on function public.dot_lookup_linked_pilot_prephub(text,text,text) to service_role;
