-- Verify the Instagram-to-lead association independently of the identifier supplied in DM.
create function public.dot_lookup_verified_prephub_v119(p_contact text,p_kind text,p_value text)
returns jsonb language sql stable security definer set search_path='' as $$
  with resolved as (
    select private.dot_prephub_linked_lead(p_contact,false) as lead_id
    where p_contact ~ '^[0-9]{1,30}$'
  )
  select jsonb_build_object('readiness_score',s.value->'readiness_score','areas',s.value->'areas')
  from resolved r
  join public.prephub_leads l on l.id=r.lead_id
  cross join lateral (select private.dot_prephub_snapshot(l.id) as value) s
  where l.current_readiness_score between 0 and 100 and s.value is not null
    and case p_kind
      when 'email' then lower(btrim(l.email))=lower(btrim(p_value))
      when 'phone' then p_value ~ '^[0-9]{10}$' and
        regexp_replace(regexp_replace(l.phone,'[^0-9]','','g'),'^1([0-9]{10})$','\1')=p_value
      when 'lead_id' then upper(btrim(l.lead_id))=upper(btrim(p_value))
      else false
    end;
$$;
revoke all on function public.dot_lookup_verified_prephub_v119(text,text,text) from public,anon,authenticated;
grant execute on function public.dot_lookup_verified_prephub_v119(text,text,text) to service_role;
