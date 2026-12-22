-- Manager → Credit: also send the day each person was archived, so Archived follows the chosen days. Read-only, otherwise unchanged.
create or replace function public.manager_creditleve_mirror()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare w constant uuid := 'd9827f83-c985-4121-875e-dd87c59cd850';
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'wid', l.id,
    'tax_docs', coalesce((select jsonb_agg(d.saved_at) from public.prephub_documents d join public.prephub_leads p on p.id = d.lead_id
      where lower(p.email) = lower(l.email) and d.state = 'saved' and d.category ilike '%tax%'), '[]'::jsonb),
    'id', coalesce(
      (select b.source_ref from public.ws_bookings b where b.lead_id = l.id and b.source_ref is not null order by b.created_at desc limit 1),
      (select h.source_ref from public.ws_hub_pool h where h.assigned_lead = l.id and h.source_ref is not null order by h.created_at desc limit 1),
      (select p.id::text from public.prephub_leads p where lower(p.email) = lower(l.email) order by p.created_at desc limit 1)),
    'sec', l.section, 'archived_at', l.archived_at, 'score', l.credit_score, 'at', l.created_at,
    'name', btrim(concat_ws(' ', l.first_name, l.last_name)), 'phone', l.phone, 'city', l.city, 'st', l.state,
    'notes', (select count(*) from public.ws_lead_notes n where n.lead_id = l.id),
    'calls', coalesce((select jsonb_agg(c.at) from (select e.created_at as at from public.ws_lead_events e where e.lead_id = l.id and e.kind = 'call_tap'
      union all select k.started_at from public.ws_calls k where k.lead_id = l.id) c), '[]'::jsonb),
    'answered', coalesce((select jsonb_agg(k.connected_at) from public.ws_calls k where k.lead_id = l.id and k.connected_at is not null), '[]'::jsonb),
    'texts', coalesce((select jsonb_agg(x.created_at) from public.ws_texts x where x.lead_id = l.id and x.direction = 'out'), '[]'::jsonb),
    'replies', coalesce((select jsonb_agg(x.created_at) from public.ws_texts x where x.lead_id = l.id and x.direction = 'in'), '[]'::jsonb),
    'steps', coalesce((select jsonb_object_agg(s.label, q.completed_at) from public.ws_lead_step_progress q
      join public.ws_pipeline_steps s on s.id = q.step_id where q.lead_id = l.id and s.workspace_id = w), '{}'::jsonb)
  ) order by l.created_at desc) from public.ws_leads l where l.workspace_id = w and l.section <> 'archived'), '[]'::jsonb);
end $$;
revoke all on function public.manager_creditleve_mirror() from public, anon;
grant execute on function public.manager_creditleve_mirror() to authenticated;
