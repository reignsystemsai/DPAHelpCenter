-- Profile photos (public, since buyers see them), and buyer-by-buyer terms when someone negotiates the default agreement.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('ft-photos', 'ft-photos', true, 8388608, '{image/jpeg,image/png}') on conflict (id) do nothing;
alter table ft_clients add own_pay text, add asked_terms timestamptz;
