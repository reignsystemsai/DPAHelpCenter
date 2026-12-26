-- RealtorLeve CRM 1 numbers follow the time range too. p_days: 0 = all time, -1 = yesterday, n = the last n Eastern days.
create or replace function private.in_days(t timestamptz, n int) returns boolean language sql stable set search_path to '' as $$
  select case when coalesce(n, 0) = 0 then true when t is null then false when n = -1 then d = 1 else d < n end
  from (select (now() at time zone 'America/New_York')::date - (t at time zone 'America/New_York')::date d) x;
$$;
revoke all on function private.in_days(timestamptz, int) from public, anon, authenticated;
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.ws_re_pipeline(text,text)'::regprocedure);
  d := replace(d, 'p_city text DEFAULT NULL::text)', 'p_city text DEFAULT NULL::text, p_days integer DEFAULT 0)');
  d := replace(d, $a$       and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment)),$a$, $b$       and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and private.in_days(l.created_at, p_days)),$b$);
  d := replace(d, $a$(p_city is null or coalesce(l.city, 'Other') = p_city)$a$, $b$(p_city is null or coalesce(l.city, 'Other') = p_city) and private.in_days(l.created_at, p_days)$b$);
  d := replace(d, $a$b.workspace_id = team and b.canceled_at is null and b.status <> 'declined')$a$, $b$b.workspace_id = team and b.canceled_at is null and b.status <> 'declined' and private.in_days(b.slot, p_days) and (p_city is null or exists (select 1 from public.ws_leads l where l.id = b.lead_id and coalesce(l.city, 'Other') = p_city)))$b$);
  d := replace(d, $a$where h.booker_workspace = team and h.lead_id is not null)$a$, $b$where h.booker_workspace = team and h.lead_id is not null and private.in_days(h.slot, p_days) and (p_city is null or exists (select 1 from public.ws_leads l where l.id = h.lead_id and coalesce(l.city, 'Other') = p_city)))$b$);
  d := replace(d, $a$h where h.lead_id is not null)$a$, $b$h where h.lead_id is not null and private.in_days(h.slot, p_days) and (p_city is null or exists (select 1 from public.ws_leads l where l.id = h.lead_id and coalesce(l.city, 'Other') = p_city)))$b$);
  d := replace(d, $a$b.realtor_id = rid and b.canceled_at is null and b.status <> 'declined')$a$, $b$b.realtor_id = rid and b.canceled_at is null and b.status <> 'declined' and private.in_days(b.slot, p_days) and (p_city is null or exists (select 1 from public.ws_leads l where l.id = b.lead_id and coalesce(l.city, 'Other') = p_city)))$b$);
  if (select count(*) from regexp_matches(d, 'private\.in_days', 'g')) <> 6 or position('p_days integer DEFAULT 0' in d) = 0 then raise exception 'ws_re_pipeline changed, stop'; end if;
  drop function public.ws_re_pipeline(text, text);
  execute d;
  revoke all on function public.ws_re_pipeline(text, text, integer) from public;
  grant execute on function public.ws_re_pipeline(text, text, integer) to anon, authenticated, service_role;
end $do$;
