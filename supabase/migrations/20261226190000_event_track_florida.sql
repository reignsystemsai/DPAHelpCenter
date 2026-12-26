-- We only serve Florida right now. Someone in Georgia isn't invited or called about PREPHUB Live. If they already signed up, they still get their link.
create or replace function private.event_area_ok(p_state text, p_zip text) returns boolean language sql immutable set search_path to '' as $$
  select coalesce(p_zip,'') ~ '^3[234]' or coalesce(p_state, case when p_zip ~ '^(30|31|398|399)' then 'GA' else 'FL' end) = 'FL'
$$;
revoke all on function private.event_area_ok(text,text) from public, anon, authenticated;
do $$ declare d text; o text; begin
  d := pg_get_functiondef('public.prephub_live_due(boolean)'::regprocedure); o := 'where d.event_date >= today and now() >= t.due_at';
  if position(o in replace(d,'private.clock()','now()')) = 0 then raise exception 'prephub_live_due changed shape'; end if;
  execute replace(d, 'where d.event_date >= today and ', 'where (t.side = ''in'' or private.event_area_ok(l.nurture_state, l.zip)) and d.event_date >= today and ');
  d := pg_get_functiondef('public.event_calls_claim()'::regprocedure); o := 'where l.nurture_track in (''prephub'',''dpa'') and not public.ws_is_test_lead';
  if position(o in d) = 0 then raise exception 'event_calls_claim changed shape'; end if;
  execute replace(d, o, 'where (private.event_area_ok(l.nurture_state, l.zip) or private.event_signed_up(l.id, ev)) and l.nurture_track in (''prephub'',''dpa'') and not public.ws_is_test_lead');
end $$;
