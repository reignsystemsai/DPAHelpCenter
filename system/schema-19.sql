-- Every buyer the loan officer approves gets a code, wherever they applied.
create or replace function ft_approved() returns setof uuid language sql stable security definer set search_path = '' as $$
  select l.id from private.ml_clients m join public.prephub_leads l on l.id = m.lead_id where m.approved_at > now() - interval '30 days'
    and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not exists (select 1 from public.ft_clients c where c.lead_id = l.id) limit 10 $$;
