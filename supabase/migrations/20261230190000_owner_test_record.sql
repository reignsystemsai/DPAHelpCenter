-- Owner tests keep working after he saves his own test application: a record with none comes first, then the newest unfinished one.
create or replace function public.welcome_call_test_lead(p_email text) returns uuid language sql stable security definer set search_path to '' as $$
  select l.id from public.prephub_autopilot_snapshot l left join public.prephub_applications a on a.lead_id = l.id
  where lower(trim(l.email)) = 'drtglobal@gmail.com' and lower(trim(p_email)) = 'drtglobal@gmail.com' and l.nurture_track = 'dpa'
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null and a.submitted_at is null
  order by (a.lead_id is not null), l.created_at desc limit 1
$$;
