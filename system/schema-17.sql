-- A buyer's own profile photo. It lives in the private bucket and only they see it. Deleting it removes the file too.
alter table public.ft_clients add column photo_path text;
