-- Doug, Dec 26 2026: CreditLeve only works credit clients (under 640). Everyone at 640+ belongs to MortgageLeve:
-- 100% ready in DPA ready, the rest in its review lists. A call already booked with the credit team happens first
-- (and two hours pass), then the client moves with their history.
do $mig$
declare d text; n text;
begin
  -- Who is in MortgageLeve: add everyone at 640+.
  d := pg_get_functiondef('private.ml_people()'::regprocedure);
  n := replace(d, 'private.under_70k(l) and not exists (select 1 from lead_operations', 'private.under_70k(l) u70, not exists (select 1 from lead_operations');
  if n = d then raise exception 'ml_people: income line not found'; end if; d := n;
  n := replace(d, 'k.starts_at > now() and k.workspace_id is distinct from private.ml_ws()) low', 'k.starts_at > now() - interval ''2 hours'' and k.workspace_id is distinct from private.ml_ws()) free');
  if n = d then raise exception 'ml_people: booked call line not found'; end if; d := n;
  n := replace(d, 'select b.*, lower(coalesce(a->>''tax_returns_2yrs''', 'select b.*, u70 and free low, lower(coalesce(a->>''tax_returns_2yrs''');
  if n = d then raise exception 'ml_people: tax line not found'; end if; d := n;
  n := replace(d, 'where eff >= 100 or low or (eff = 75', 'where eff >= 100 or low or (c2 >= 640 and free) or (eff = 75');
  if n = d then raise exception 'ml_people: rule not found'; end if;
  execute n;

  -- 640+ no longer goes to the credit team.
  d := pg_get_functiondef('public.ws_pilot_sync()'::regprocedure);
  n := regexp_replace(d, '\s*-- Dec 20 2026: credit 640\+.*?= ''mortgage''\)\)', ')');
  if n = d then raise exception 'ws_pilot_sync: 640+ rule not found'; end if;
  execute n;

  -- Someone who came in at 640+ was never a credit client: move the card itself at any stage, so there is no second copy.
  -- A client kept with the credit team for a booked call is let go once that call is over.
  d := pg_get_functiondef('private.ml_sync(boolean)'::regprocedure);
  n := replace(d, 'for r in select p.id, p.score', $x$delete from private.ml_clients c where c.with_credit_team and c.ws_lead_id is null
    and not exists (select 1 from public.ws_bookings k where k.source_ref = c.lead_id::text and k.status in ('booked','confirmed') and k.starts_at > now() - interval '2 hours' and k.workspace_id is distinct from private.ml_ws());
  for r in select p.id, p.score, exists (select 1 from public.prephub_leads l where l.id = p.id and (l.assessment->>'credit_score')::numeric >= 640) came_640$x$);
  if n = d then raise exception 'ml_sync: loop not found'; end if; d := n;
  n := replace(d, 'private.ml_take(r.id, r.score, p_all)', 'private.ml_take(r.id, r.score, p_all or r.came_640)');
  if n = d then raise exception 'ml_sync: take not found'; end if;
  execute n;
end $mig$;
