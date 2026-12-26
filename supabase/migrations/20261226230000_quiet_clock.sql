-- One rule for every PREPHUB nudge: opening PREPHUB, finishing a step or answering us restarts the clock.
create or replace function private.prephub_quiet_since(p_lead uuid, p_from timestamptz)
returns timestamptz language sql stable security definer set search_path to '' as $$
  select greatest(p_from,
    (select max(p.seen_at) from public.prephub_page_presence p where p.lead_id=p_lead),
    (select max(t.completed_at) from public.preparation_tasks t where t.lead_id=p_lead and t.completed),
    (select max(c.occurred_at) from public.lead_communications c where c.lead_id=p_lead and c.direction='inbound'));
$$;
revoke all on function private.prephub_quiet_since(uuid,timestamptz) from public, anon, authenticated;

-- Day 7, 14 and 30 texts: timed from the last sign of effort. The event key stays the same, so nobody gets one twice.
do $do$
declare d text := pg_get_functiondef('public.prephub_sms_claim()'::regprocedure); n text;
begin
  n := replace(d, $a$'step_'||d,milestone+make_interval(days=>d),milestone+make_interval(days=>d+3),null::uuid,$a$,
    $b$'step_'||d,quiet+make_interval(days=>d),quiet+make_interval(days=>d+3),null::uuid,$b$);
  if n=d then raise exception 'step text timing not found'; end if; d := n;
  n := replace(d, $a$(select greatest(l.claimed_at,l.section_completed_at) milestone) m$a$,
    $b$(select greatest(l.claimed_at,l.section_completed_at) milestone) m
      cross join lateral (select private.prephub_quiet_since(l.id,milestone) quiet) z$b$);
  if n=d then raise exception 'step text milestone not found'; end if; d := n;
  n := replace(d, $a$and milestone+make_interval(days=>d) between$a$, $b$and quiet+make_interval(days=>d) between$b$);
  if n=d then raise exception 'step text window not found'; end if; d := n;
  -- A text already waiting moves back if the person returns before it goes out.
  n := replace(d, $a$  with due as ($a$, $b$  update private.prephub_sms_queue q
    set due_at=z.quiet+make_interval(days=>z.days), expires_at=z.quiet+make_interval(days=>z.days+3), detail='They came back, so the clock restarted'
  from (select w.id, split_part(w.kind,'_',2)::integer days, private.prephub_quiet_since(w.lead_id,null) quiet
    from private.prephub_sms_queue w where w.status='queued' and not w.is_test and w.kind in ('step_7','step_14','step_30')) z
  where q.id=z.id and q.status='queued' and z.quiet+make_interval(days=>z.days)>greatest(now(),q.due_at);

  with due as ($b$);
  if n=d then raise exception 'step text queue not found'; end if;
  execute n;
end $do$;

-- Weekly "Pick up your PREPHUB plan": after the first one, only when they have been quiet a week and got no income email in the last three days.
do $do$
declare d text := pg_get_viewdef('private.prephub_weekly_75_state'::regclass);
begin
  d := rtrim(btrim(d), ';');
  if d !~ 'age\.week' then raise exception 'weekly view changed'; end if;
  execute 'create or replace view private.prephub_weekly_75_state with (security_invoker=true) as ' || d ||
    $q$ and (age.week < 1 or (private.prephub_quiet_since(l.id, null) is null or private.prephub_quiet_since(l.id, null) <= now()-interval '7 days')
      and not exists (select 1 from public.prephub_autopilot_jobs j where j.lead_id=l.id and j.channel='email' and j.step_key like 'income-%'
        and j.status='sent' and j.updated_at > now()-interval '3 days'))$q$;
end $do$;
