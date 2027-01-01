-- Someone could open a new PREPHUB with an email that isn't theirs and create a password.
-- The first time the real owner proves the email, any password made before that stops working.
drop function if exists public.prephub_email_proved(text, uuid, uuid);
create function public.prephub_email_proved(p_email text, p_keep uuid default null, p_token uuid default null, p_same boolean default false)
returns boolean language plpgsql security definer set search_path to '' as $$
declare who text := lower(trim(coalesce(p_email, '')));
begin
  update private.prephub_first_visits v set proven_at = now()
  where v.email = who and v.proven_at is null
    and (p_token is null or v.token_hash <> extensions.digest(p_token::text, 'sha256'));
  if not found then return false; end if;
  -- They opened the emailed link in the same browser they're already signed in on, so it was them all along.
  if p_same then return true; end if;
  update auth.users u set encrypted_password = '', raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb) - 'pw'
  where lower(u.email) = who;
  delete from auth.sessions s using auth.users u
  where u.id = s.user_id and lower(u.email) = who and (p_keep is null or s.id <> p_keep);
  return true;
end $$;
revoke all on function public.prephub_email_proved(text, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.prephub_email_proved(text, uuid, uuid, boolean) to service_role;
