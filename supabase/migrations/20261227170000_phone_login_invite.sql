-- One welcome text per approved number, sent once, only from a one-time ticket made in the database.
alter table private.ws_phones add column invite text check (length(invite) <= 600), add column invite_ticket uuid unique, add column invited_at timestamptz;
create function public.leve_phone_invite(p_ticket uuid) returns jsonb language sql security definer set search_path to '' as $$
  with x as (update private.ws_phones set invited_at = now() where invite_ticket = p_ticket and invited_at is null and invite is not null returning phone, invite)
  select jsonb_build_object('phone', phone, 'text', invite) from x;
$$;
revoke all on function public.leve_phone_invite(uuid) from public, anon, authenticated;
grant execute on function public.leve_phone_invite(uuid) to service_role;
