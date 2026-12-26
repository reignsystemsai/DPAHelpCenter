-- Every buyer the loan officer approves gets a code, wherever they applied. Both checks use the one shared rule for "approved".
create or replace function ft_approved() returns setof uuid language sql stable security definer set search_path = '' as $$
  select l.id from public.prephub_leads l where l.created_at > now() - interval '1 year' and private.ft_is_approved(l.id) > now() - interval '30 days'
    and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not exists (select 1 from public.ft_clients c where c.lead_id = l.id) limit 10 $$;
create or replace function ft_code_lookup(p_first text, p_last text, p_email text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lead', l.id, 'first', l.first_name, 'last', l.last_name, 'phone', l.phone, 'email', l.email, 'client', c.id, 'until', c.code_expires_at,
      'approved', coalesce(c.code_expires_at > now(), false) or coalesce(a.at > now() - interval '90 days', false), 'ended', c.id is not null or a.at is not null,
      'officer', (select jsonb_build_object('name', w.owner_name, 'email', w.contact_email) from public.ws_workspaces w where w.id = private.ml_ws()))
    from public.prephub_leads l cross join lateral (select private.ft_is_approved(l.id) at) a left join public.ft_clients c on c.lead_id = l.id and not c.sample
    where lower(btrim(l.email)) = lower(btrim(p_email)) and p_email like '%@%'
      and regexp_replace(lower(l.last_name), '[^[:alnum:]]', '', 'g') = regexp_replace(lower(p_last), '[^[:alnum:]]', '', 'g') and regexp_replace(lower(p_last), '[^[:alnum:]]', '', 'g') <> ''
      and split_part(lower(btrim(l.first_name)), ' ', 1) = split_part(lower(btrim(p_first)), ' ', 1)
    order by (coalesce(c.code_expires_at > now(), false) or coalesce(a.at > now() - interval '90 days', false)) desc, l.created_at desc limit 1 $$;
