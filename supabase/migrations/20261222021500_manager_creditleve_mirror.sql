-- Manager → Credit: read-only mirror of the CreditLeve CRM 2 board (same people, stages, points). Active managers only.
create or replace function public.manager_creditleve_mirror()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare w constant uuid := 'd9827f83-c985-4121-875e-dd87c59cd850';
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'wid', l.id,
    'id', coalesce(
      (select b.source_ref from public.ws_bookings b where b.lead_id = l.id and b.source_ref is not null order by b.created_at desc limit 1),
      (select h.source_ref from public.ws_hub_pool h where h.assigned_lead = l.id and h.source_ref is not null order by h.created_at desc limit 1),
      (select p.id::text from public.prephub_leads p where lower(p.email) = lower(l.email) order by p.created_at desc limit 1)),
    'sec', l.section, 'score', l.credit_score, 'at', l.created_at,
    'name', btrim(concat_ws(' ', l.first_name, l.last_name)), 'phone', l.phone, 'city', l.city, 'st', l.state,
    'notes', (select count(*) from public.ws_lead_notes n where n.lead_id = l.id),
    'steps', coalesce((select jsonb_object_agg(s.label, q.completed_at) from public.ws_lead_step_progress q
      join public.ws_pipeline_steps s on s.id = q.step_id where q.lead_id = l.id and s.workspace_id = w), '{}'::jsonb)
  ) order by l.created_at desc) from public.ws_leads l where l.workspace_id = w and l.section <> 'archived'), '[]'::jsonb);
end $$;
revoke all on function public.manager_creditleve_mirror() from public, anon;
grant execute on function public.manager_creditleve_mirror() to authenticated;
