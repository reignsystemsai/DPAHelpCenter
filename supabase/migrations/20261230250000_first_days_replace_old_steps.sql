-- The older follow-ups for these days stop for everyone the first 3 days covers, so nobody gets both. Later days are unchanged.
create or replace function private.prephub_dpa_journey_has_text(p_step text) returns boolean language sql immutable set search_path to '' as $$
  select p_step in ('ready','application_start_4d','application_start_10d','application_open_2d','application_open_5d','application_open_10d') or p_step like 'check_in_%'; -- the congratulations text goes out on its own, right away
$$;
do $$ declare v text := rtrim(pg_get_viewdef('private.prephub_dpa_journey_steps'::regclass), E'; \n'); begin
  execute 'create or replace view private.prephub_dpa_journey_steps as select old.* from (' || v || ') old where not (private.first_days_covers(old.ready_at) and (old.step in (''workshop_watched'',''workshop_unwatched_24h'',''application_start_4d'') or old.step = ''application_open_2d'' and private.first_day(old.application_opened_at) <= private.first_day(old.ready_at) + 2))';
end $$;
-- A text or email back also holds Daisy's second try.
do $$ declare f text := pg_get_functiondef('public.welcome_calls_claim()'::regprocedure); a text := 'and timezone(''America/New_York'', now())::time >= st.retry_at and f.callback_at is null'; begin
  if position(a in f) = 0 then raise exception 'welcome_calls_claim changed'; end if;
  execute replace(f, a, a || E'\n        and not exists (select 1 from public.lead_communications m where m.lead_id = f.lead_id and m.direction = ''inbound'' and m.channel in (''sms'',''email'') and m.occurred_at >= f.created_at)');
end $$;
