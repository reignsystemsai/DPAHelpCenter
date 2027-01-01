-- The client's own pre-approval letter, for PREPHUB. Only the server can ask, after it has checked who is signed in.
-- Nothing about a letter comes back until the owner has pushed Send congratulations, and it goes away again if they mark the file Not yet.
create function public.prephub_letter(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'applied', exists (select 1 from public.prephub_applications a where a.lead_id = p_lead and a.submitted_at is not null),
    'ready', h.lead_id is not null, 'until', h.good_until, 'path', h.letter_path)
  from (select 1) one left join private.home_files h on h.lead_id = p_lead and h.approved_at is not null and h.not_yet_at is null and h.letter_path is not null;
$$;
revoke all on function public.prephub_letter(uuid) from public, anon, authenticated;
grant execute on function public.prephub_letter(uuid) to service_role;
