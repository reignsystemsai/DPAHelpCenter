-- First visit: a brand-new buyer goes from the website straight into PREPHUB with no code. Coming back takes a code.
-- It is only for an email nobody has used here before, and only once. Anyone we already know gets a code at their own email.
create table if not exists private.prephub_first_visits (
  email text primary key,
  lead_id uuid not null,
  token_hash bytea not null,
  given_at timestamptz not null default now(),
  proven_at timestamptz
);
revoke all on private.prephub_first_visits from public, anon, authenticated;

create or replace function public.prephub_first_visit(p_lead uuid) returns uuid
language plpgsql security definer set search_path to '' as $$
declare who text; secret uuid;
begin
  select lower(trim(l.email)) into who from public.prephub_leads l
  where l.id = p_lead and l.user_id is null and l.created_at > now() - interval '2 hours';
  if who is null or who = '' then return null; end if;
  if exists (select 1 from auth.users u where lower(u.email) = who and u.last_sign_in_at is not null)
    or exists (select 1 from public.prephub_leads o where lower(trim(o.email)) = who and o.id <> p_lead)
    or exists (select 1 from public.prephub_applications a where a.lead_id = p_lead)
    or exists (select 1 from public.prephub_shares s where lower(s.email) = who)
    or exists (select 1 from private.prephub_first_visits v where v.email = who) then return null; end if;
  secret := public.prephub_issue_entry_link(p_lead, 'prephub');
  if secret is null then return null; end if;
  insert into private.prephub_first_visits (email, lead_id, token_hash)
  values (who, p_lead, extensions.digest(secret::text, 'sha256')) on conflict (email) do nothing;
  if not found then return null; end if;
  return secret;
end $$;

-- The first time they prove the email is theirs (a code, or a link we emailed), any earlier no-code visit is signed out.
-- So if a stranger typed someone's email on the website, they are out the moment the real person signs in.
create or replace function public.prephub_email_proved(p_email text, p_keep uuid default null, p_token uuid default null) returns boolean
language plpgsql security definer set search_path to '' as $$
declare who text := lower(trim(coalesce(p_email, '')));
begin
  update private.prephub_first_visits v set proven_at = now()
  where v.email = who and v.proven_at is null
    and (p_token is null or v.token_hash <> extensions.digest(p_token::text, 'sha256'));
  if not found then return false; end if;
  delete from auth.sessions s using auth.users u
  where u.id = s.user_id and lower(u.email) = who and (p_keep is null or s.id <> p_keep);
  return true;
end $$;
revoke all on function public.prephub_first_visit(uuid) from public, anon, authenticated;
revoke all on function public.prephub_email_proved(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.prephub_first_visit(uuid) to service_role;
grant execute on function public.prephub_email_proved(text, uuid, uuid) to service_role;
