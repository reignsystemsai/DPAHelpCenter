-- A PREPHUB link in an email or text used to work once, for 7 days. Most people tapped later, or twice, and got nowhere.
-- Now it keeps working for 30 days, until they create a password. After that it takes them to sign in with their email filled in.
-- The no-code link the website uses right after the form still works once.
create or replace function private.prephub_has_password(p_email text) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from auth.users u where lower(u.email) = lower(trim(p_email)) and u.raw_user_meta_data ->> 'pw' = 'true')
$$;
revoke all on function private.prephub_has_password(text) from public, anon, authenticated;

create or replace function public.prephub_redeem_entry_link(p_token uuid) returns jsonb language sql security definer set search_path to '' as $$
  update private.prephub_entry_links r set redeemed_at = coalesce(r.redeemed_at, now())
  from public.prephub_autopilot_snapshot l
  where r.token_hash = extensions.digest(p_token::text,'sha256') and r.lead_id = l.id
    and r.email = lower(trim(l.email)) and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and (r.destination = 'prephub' or l.nurture_track = 'dpa')
    and (r.redeemed_at is null and r.expires_at > now() and (r.destination <> 'prephub' or not private.prephub_has_password(r.email))
      or r.destination = 'prephub' and r.expires_at > now() - interval '23 days' and not private.prephub_has_password(r.email)
        and not exists (select 1 from private.prephub_first_visits v where v.token_hash = r.token_hash)
      or r.destination = 'application' and r.expires_at > now() - interval '60 days' and not exists (select 1 from public.prephub_applications a where a.lead_id = l.id))
  returning jsonb_build_object('email',r.email,'lead_id',l.lead_id,'destination',r.destination);
$$;
-- Whose link it was, so the sign-in page can fill in their email.
create or replace function public.prephub_entry_link_signin(p_token uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('email',r.email,'password',private.prephub_has_password(r.email))
  from private.prephub_entry_links r join public.prephub_autopilot_snapshot l on l.id = r.lead_id
  where r.token_hash = extensions.digest(p_token::text,'sha256') and r.destination = 'prephub' and r.email = lower(trim(l.email))
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and not exists (select 1 from private.prephub_first_visits v where v.token_hash = r.token_hash)
$$;
revoke all on function public.prephub_redeem_entry_link(uuid), public.prephub_entry_link_signin(uuid) from public, anon, authenticated;
grant execute on function public.prephub_redeem_entry_link(uuid), public.prephub_entry_link_signin(uuid) to service_role;
