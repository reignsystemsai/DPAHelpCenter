create function public.manager_prephub_crm_facts()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with active_leads as materialized (
    select l.id, l.claimed_at, l.credit_plan_request
    from public.prephub_leads l
    left join public.lead_operations o on o.lead_id = l.id
    where (select private.is_manager())
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  ), nancy as (
    select distinct on (d.lead_id) d.lead_id, d.step, d.due_at, d.hold_reason
    from private.nancy_due_steps d
    join active_leads l on l.id = d.lead_id
    left join private.nancy_stuck_steps s using (lead_id, step, due_at)
    where s.pushed_at is null
    order by d.lead_id, d.priority, d.due_at, d.step
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'login', coalesce(l.claimed_at, presence.first_seen, w.updated_at, reports.first_upload),
    'sections', w.content#>'{credit_inputs,prepHubReadiness,sections}',
    'income_entered', jsonb_path_exists(w.content,
      '$.household_income.people[*] ? (@.sampleStub != true || !exists(@.sampleStub)).fields ? (@.rate.double() > 0 || @.gross.double() > 0 || @.profit.double() > 0 || @.other.double() > 0)'),
    'debts_confirmed', w.content#>'{household_income,debtsConfirmed}' = 'true'::jsonb,
    'housing_entered', jsonb_path_exists(w.content, '$.household_income.housing ? (@.double() > 0)'),
    'employment_entered', jsonb_path_exists(w.content, '$.household_income.employment_history.people[*].entries[*]'),
    'tax_filing_status', case when jsonb_path_exists(w.content, '$.credit_inputs.taxPreparation.people.*.* ? (@.filed == false)')
      then 'pending' when jsonb_path_exists(w.content, '$.credit_inputs.taxPreparation.people.*.* ? (@.filed == true)')
      then 'started' end,
    'credit', jsonb_build_object(
      'path', coalesce(path.data->>'path', case when l.credit_plan_request->>'requested_at' is not null then 'paid' end),
      'check_back', path.data->>'check_back',
      'partner', credit.partner,
      'started', credit.started,
      'reports', coalesce(reports.total, 0) = 3,
      'reviewed', jsonb_typeof(w.content->'credit_review') = 'object' or w.content#>'{pathway_tasks,flags}' = 'true'::jsonb,
      'disputes', credit.disputes or coalesce(w.content->>'disputes_sent' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', false),
      'tracking', w.content#>'{pathway_tasks,followup}' = 'true'::jsonb
    ),
    'nancy', case when n.step is not null then jsonb_build_object('step', n.step, 'due_at', n.due_at, 'hold', n.hold_reason) end
  )), '[]'::jsonb)
  from active_leads l
  left join public.prephub_credit_workbooks w on w.lead_id = l.id
  left join nancy n on n.lead_id = l.id
  left join lateral (
    select min(p.seen_at) as first_seen from public.prephub_page_presence p where p.lead_id = l.id
  ) presence on true
  left join lateral (
    select count(distinct lower(r.bureau)) as total, min(r.created_at) as first_upload
    from public.prephub_credit_reports r
    where r.lead_id = l.id and lower(r.bureau) in ('experian','equifax','transunion')
  ) reports on true
  left join lateral (
    select e.data, e.occurred_at
    from private.credit_journey_events e where e.lead_id = l.id and e.kind = 'path'
    order by e.occurred_at desc, e.id desc limit 1
  ) path on true
  left join lateral (
    select coalesce(bool_or(e.kind = 'partner_contact'), false) as partner,
      coalesce(bool_or(e.kind = 'plan_started'), false) as started,
      coalesce(bool_or(e.kind = 'disputes_sent'), false) as disputes
    from private.credit_journey_events e
    where e.lead_id = l.id and (path.occurred_at is null or e.occurred_at >= path.occurred_at)
  ) credit on true
$$;

revoke all on function public.manager_prephub_crm_facts() from public, anon, authenticated;
grant execute on function public.manager_prephub_crm_facts() to authenticated;
