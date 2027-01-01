-- Every finished application, so its 1003 is waiting in the Manager. Only who, when and whether it was downloaded; the file itself is still made fresh, behind the owner's 6-digit code.
create function public.manager_1003s() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not exists (select 1 from public.manager_members m where m.user_id = (select auth.uid()) and m.active and m.role = 'owner') then raise exception 'Owner access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.lead_id, 'at', a.submitted_at, 'score', l.current_readiness_score,
      'got', (select max(x.occurred_at) from public.prephub_application_audit x where x.lead_id = a.lead_id and x.event = 'exported'),
      'co', (select case when c.submitted_at is null then 'waiting' else 'in' end from public.prephub_application_coborrowers c where c.lead_id = a.lead_id limit 1),
      'co_at', (select c.submitted_at from public.prephub_application_coborrowers c where c.lead_id = a.lead_id limit 1)) order by a.submitted_at desc)
    from public.prephub_applications a join public.prephub_leads l on l.id = a.lead_id left join public.lead_operations o on o.lead_id = a.lead_id
    where a.submitted_at is not null and o.archived_at is null and o.deleted_at is null), '[]');
end $$;
revoke all on function public.manager_1003s() from public, anon, authenticated;
grant execute on function public.manager_1003s() to authenticated;
