insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reign-coding-source', 'reign-coding-source', false, 8388608, array['application/octet-stream'])
on conflict (id) do nothing;
