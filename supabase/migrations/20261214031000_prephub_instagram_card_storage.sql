insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prephub-instagram-cards', 'prephub-instagram-cards', true, 2000000, array['image/png','text/csv'])
on conflict (id) do nothing;

create table private.prephub_instagram_card_writer (
  key_digest text primary key check (key_digest ~ '^[a-f0-9]{64}$')
);

create function public.prephub_instagram_card_writer_allowed(p_digest text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.prephub_instagram_card_writer where key_digest = p_digest)
$$;

revoke all on function public.prephub_instagram_card_writer_allowed(text) from public, anon, authenticated;
grant execute on function public.prephub_instagram_card_writer_allowed(text) to service_role;
