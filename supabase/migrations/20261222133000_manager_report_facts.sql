-- Manager reporting: real sign-ins from the login system, and the steps archived people had already taken. Read-only, active managers only.
create or replace function public.manager_report_facts()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'signins', coalesce((select jsonb_object_agg(q.id, q.days) from (
      select l.id, jsonb_agg(distinct u.last_sign_in_at) as days
      from public.prephub_leads l join auth.users u on u.id = l.user_id or lower(u.email) = lower(l.email)
      where u.last_sign_in_at is not null group by l.id) q), '{}'::jsonb),
    'steps', coalesce((select jsonb_object_agg(p.lead_id, p.items) from (
      select r.lead_id, jsonb_object_agg(r.action, jsonb_build_object('days', r.days)) as items from (
        select a.lead_id, a.action, array_agg(distinct (a.occurred_at at time zone 'America/New_York')::date) as days
        from public.manager_prephub_activity a join public.lead_operations o on o.lead_id = a.lead_id
        where a.action > 0 and a.occurred_at <= now() and o.archived_at is not null and o.deleted_at is null
        group by a.lead_id, a.action) r
      group by r.lead_id) p), '{}'::jsonb));
end $$;
revoke all on function public.manager_report_facts() from public, anon;
grant execute on function public.manager_report_facts() to authenticated;
