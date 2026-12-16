create or replace function public.manager_prephub_journey_progress()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with visible as materialized (
    select l.id, l.claimed_at, l.credit_plan_request, l.nurture_track, l.phone
    from public.prephub_leads l
    left join public.lead_operations o on o.lead_id = l.id
    where (select auth.uid()) is not null and (select private.is_manager())
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id, 'last_template', sent.template_id, 'last_sent_at', sent.processed_at,
    'next_template', pending.template_id, 'next_due_at', pending.due_at,
    'facts', jsonb_build_object(
      'released', public.prephub_credit_journey_released(l.id),
      'can_plan', l.nurture_track = 'prephub' and snap.stop_reason is null and snap.id is not null,
      'credit_only', snap.next_section = 'credit' and not exists (
        select 1 from public.preparation_tasks t where t.lead_id = l.id and not t.completed and t.task_key <> 'credit'),
      'login_at', l.claimed_at, 'paid_at', l.credit_plan_request->>'requested_at',
      'submitted_at', app.submitted_at, 'reports_at', reports.ready_at,
      'sms_stopped', coalesce(suppression.stopped,false),
      'events', coalesce(event.items,'[]'::jsonb),
      'disputes_at', coalesce(event.disputes_at, case when w.content->>'disputes_sent' ~ '^\d{4}-\d{2}-\d{2}$' then w.updated_at end),
      'receipts', coalesce(history.items,'[]'::jsonb)),
    'last_step_at', greatest(event.occurred_at, reports.ready_at),
    'reviewed_at', case when jsonb_typeof(w.content->'credit_review') = 'object'
      then coalesce(w.content#>>'{credit_review,reviewed_at}',w.updated_at::text) end
  )), '[]'::jsonb)
  from visible l
  left join public.prephub_autopilot_snapshot snap on snap.id = l.id
  left join public.prephub_applications app on app.lead_id = l.id
  left join private.prephub_sms_suppression suppression on suppression.phone = private.prephub_e164(l.phone)
  left join public.prephub_credit_workbooks w on w.lead_id = l.id
  left join lateral (
    select case when count(*) = 3 then max(first_upload) end as ready_at
    from (
      select min(r.created_at) as first_upload
      from public.prephub_credit_reports r
      where r.lead_id = l.id and lower(r.bureau) in ('experian','equifax','transunion')
      group by lower(r.bureau)
    ) bureaus
  ) reports on true
  left join lateral (
    select d.template_id, d.processed_at
    from private.credit_journey_deliveries d
    where d.lead_id = l.id and d.test_run is null and d.status = 'accepted'
    order by d.processed_at desc nulls last, d.id desc limit 1
  ) sent on true
  left join lateral (
    select d.template_id, d.due_at
    from private.credit_journey_deliveries d
    where d.lead_id = l.id and d.test_run is null and d.status in ('queued', 'working')
      and d.expires_at > now()
    order by d.due_at, d.id limit 1
  ) pending on true
  left join lateral (
    select max(e.occurred_at) filter (where e.kind in
      ('path','partner_contact','plan_started','going_well','disputes_sent','returned')) as occurred_at,
      max(e.occurred_at) filter (where e.kind = 'disputes_sent') as disputes_at,
      jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'occurred_at',e.occurred_at,
        'data',jsonb_build_object('path',e.data->>'path','previous',e.data->>'previous',
          'check_back',e.data->>'check_back')) order by e.occurred_at,e.id) as items
    from private.credit_journey_events e
    where e.lead_id = l.id and e.kind in
      ('path','partner_contact','plan_started','going_well','not_started','outside_delay',
       'analysis_question','needs_person','challenge_choice','stopped','missed_call','disputes_sent','returned')
  ) event on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('template',d.template_id,'key',d.event_key)) as items
    from private.credit_journey_deliveries d
    where d.lead_id = l.id and d.test_run is null and d.status in ('working','accepted','uncertain')
  ) history on true
$$;

revoke all on function public.manager_prephub_journey_progress() from public, anon, authenticated;
grant execute on function public.manager_prephub_journey_progress() to authenticated;
