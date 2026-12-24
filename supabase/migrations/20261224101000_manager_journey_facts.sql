-- Manager → Call journey: the steps clients take that no other Manager read returns. Read-only, active managers only.
create or replace function public.manager_journey_facts()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'people', coalesce((select jsonb_object_agg(q.id, jsonb_strip_nulls(to_jsonb(q) - 'id')) from (
      select l.id,
        coalesce((select min(e.occurred_at) from private.credit_journey_events e where e.lead_id = l.id and e.kind = 'path'),
          (l.credit_plan_request->>'requested_at')::timestamptz) as path,
        (select min(r.created_at) from public.prephub_credit_reports r where r.lead_id = l.id) as report,
        (w.content#>>'{credit_review,analyzed_at}')::timestamptz as review,
        case when s.r#>>'{sections,income}' = '25' and s.r#>>'{assessed,income}' = 'true' then s.at end as income,
        case when s.r#>>'{sections,employment}' = '25' and s.r#>>'{assessed,employment}' = 'true' then s.at end as job,
        case when s.r#>>'{sections,taxes}' = '25' and s.r#>>'{assessed,taxes}' = 'true' then s.at end as taxes,
        case when s.r#>>'{sections,credit}' = '25' and s.r#>>'{assessed,credit}' = 'true' then s.at end as credit,
        -- Asked for the application link by email and never came back through it.
        (select max(a.created_at) from public.prephub_application_starts a where a.lead_id is null and lower(a.email) = lower(l.email)) as asked,
        (select c.occurred_at from public.lead_communications c where c.lead_id = l.id and c.direction = 'inbound' and c.channel = 'sms'
          and c.metadata->>'keyword' in ('STOP', 'START') order by c.occurred_at desc limit 1) as stop_at,
        (select c.metadata->>'keyword' from public.lead_communications c where c.lead_id = l.id and c.direction = 'inbound' and c.channel = 'sms'
          and c.metadata->>'keyword' in ('STOP', 'START') order by c.occurred_at desc limit 1) as stop
      from public.prephub_leads l
      left join public.prephub_credit_workbooks w on w.lead_id = l.id
      cross join lateral (select w.content#>'{credit_inputs,prepHubReadiness}' as r, (w.content#>>'{credit_inputs,prepHubReadiness,recorded_at}')::timestamptz as at) s
    ) q where coalesce(q.path, q.report, q.review, q.income, q.job, q.taxes, q.credit, q.asked, q.stop_at) is not null), '{}'::jsonb),
    -- The same, for people who never became a lead at all.
    'asked', coalesce((select jsonb_agg(jsonb_build_object('n', q.n, 'ph', q.ph, 't', q.t)) from (
      select btrim(concat_ws(' ', max(a.details->>'firstName'), max(a.details->>'lastName'))) as n, max(a.details->>'phone') as ph, max(a.created_at) as t
      from public.prephub_application_starts a
      where a.lead_id is null and a.email !~* 'drtglobal' and not exists (select 1 from public.prephub_leads l where lower(l.email) = lower(a.email))
      group by lower(a.email)) q), '[]'::jsonb));
end $$;
revoke all on function public.manager_journey_facts() from public, anon;
grant execute on function public.manager_journey_facts() to authenticated;
