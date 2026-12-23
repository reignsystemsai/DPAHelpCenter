-- Manager live numbers: one short value that changes whenever any lead, booking, call, text, step or archive changes. Read-only, active managers only.
create or replace function public.manager_change_stamp()
returns text language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return (select md5(string_agg(s.t || ':' || s.n || ':' || coalesce(s.v, 0), ',' order by s.t)) from (
      select 'prephub_leads' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.prephub_leads x
      union all select 'lead_operations' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.lead_operations x
      union all select 'lead_communications' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.lead_communications x
      union all select 'preparation_tasks' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.preparation_tasks x
      union all select 'manager_prephub_activity' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.manager_prephub_activity x
      union all select 'prephub_audit_leads' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.prephub_audit_leads x
      union all select 'prephub_documents' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.prephub_documents x
      union all select 'daisy_crm_actions' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.daisy_crm_actions x
      union all select 'ws_leads' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.ws_leads x
      union all select 'ws_bookings' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.ws_bookings x
      union all select 'ws_lead_step_progress' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.ws_lead_step_progress x
      union all select 'ws_texts' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.ws_texts x
      union all select 'ws_calls' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.ws_calls x
      union all select 'ws_lead_events' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.ws_lead_events x
      union all select 'ws_lead_notes' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.ws_lead_notes x
      union all select 'ws_hub_pool' as t, count(*) as n, max(x.xmin::text::bigint) as v from public.ws_hub_pool x
    ) s);
end $$;
revoke all on function public.manager_change_stamp() from public, anon;
grant execute on function public.manager_change_stamp() to authenticated;
