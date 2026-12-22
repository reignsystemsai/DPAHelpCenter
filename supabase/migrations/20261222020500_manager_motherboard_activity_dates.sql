-- Adds the date of every CreditLeve booking and text, so counts can follow the chosen days.
-- Manager → Today / PREPHUB / Credit / Taxes / Review: read-only CreditLeve activity per PREPHUB lead.
-- Dates and counts only (no message text, no contact details). Active Network Manager logins only.
create or replace function public.manager_motherboard_activity()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare w constant uuid := 'd9827f83-c985-4121-875e-dd87c59cd850';
begin
  if not private.is_manager() then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  return coalesce((
    with leads as (
      select l.id, coalesce(
        (select b.source_ref from public.ws_bookings b where b.lead_id = l.id and b.source_ref is not null order by b.created_at desc limit 1),
        (select h.source_ref from public.ws_hub_pool h where h.assigned_lead = l.id and h.source_ref is not null order by h.created_at desc limit 1),
        (select p.id::text from public.prephub_leads p where lower(p.email) = lower(l.email) order by p.created_at desc limit 1)) as ref
      from public.ws_leads l where l.workspace_id = w
    ), steps as (
      select q.lead_id, s.label, min(q.completed_at) as at
      from public.ws_lead_step_progress q join public.ws_pipeline_steps s on s.id = q.step_id
      where s.workspace_id = w and s.label in ('Picked up', 'Report collected', 'Report reviewed', 'Payment')
      group by 1, 2
    ), facts as (
      select l.ref as id,
        (select max(b.created_at) from public.ws_bookings b where b.lead_id = l.id and b.status <> 'canceled') as bk,
        (select min(b.starts_at) from public.ws_bookings b where b.lead_id = l.id and b.status <> 'canceled' and b.starts_at > now()) as nx,
        (select at from steps s where s.lead_id = l.id and s.label = 'Picked up') as pu,
        (select at from steps s where s.lead_id = l.id and s.label = 'Report collected') as rc,
        (select at from steps s where s.lead_id = l.id and s.label = 'Report reviewed') as rv,
        (select at from steps s where s.lead_id = l.id and s.label = 'Payment') as pd,
        (select max(x.created_at) from public.ws_texts x where x.lead_id = l.id and x.direction = 'out') as tx,
        (select count(*) from public.ws_texts x where x.lead_id = l.id and x.direction = 'out') as tn,
        (select coalesce(jsonb_agg(x.created_at), '[]'::jsonb) from public.ws_texts x where x.lead_id = l.id and x.direction = 'out') as txs,
        (select coalesce(jsonb_agg(b.created_at), '[]'::jsonb) from public.ws_bookings b where b.lead_id = l.id and b.status <> 'canceled') as bks
      from leads l where l.ref is not null
    )
    select jsonb_agg(to_jsonb(g)) from (
      select id, max(bk) bk, min(nx) nx, min(pu) pu, min(rc) rc, min(rv) rv, min(pd) pd, max(tx) tx, sum(tn)::int tn,
        jsonb_path_query_array(jsonb_agg(txs), '$[*][*]') txs, jsonb_path_query_array(jsonb_agg(bks), '$[*][*]') bks
      from facts group by id
      having coalesce(max(bk), min(nx), min(pu), min(rc), min(rv), min(pd), max(tx)) is not null
    ) g), '[]'::jsonb);
end $$;
revoke all on function public.manager_motherboard_activity() from public, anon;
grant execute on function public.manager_motherboard_activity() to authenticated;
