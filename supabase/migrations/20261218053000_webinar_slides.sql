-- Slides for the monthly live webinar: uploaded from the Calendar, shown in the Live Room.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('webinar-slides', 'webinar-slides', false, 52428800,
  array['application/pdf','image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

drop policy if exists "Managers can read webinar slides" on storage.objects;
drop policy if exists "Managers can upload webinar slides" on storage.objects;
drop policy if exists "Managers can delete webinar slides" on storage.objects;
create policy "Managers can read webinar slides" on storage.objects for select to authenticated
  using (bucket_id = 'webinar-slides' and private.is_manager());
create policy "Managers can upload webinar slides" on storage.objects for insert to authenticated
  with check (bucket_id = 'webinar-slides' and private.is_manager());
create policy "Managers can delete webinar slides" on storage.objects for delete to authenticated
  using (bucket_id = 'webinar-slides' and private.is_manager());

-- The monthly live webinar block opens this webinar's host Live Room (PREPHUB Live room).
alter table private.doug_calendar_blocks add column if not exists webinar_id uuid;
update private.doug_calendar_blocks b set webinar_id = a.intro_webinar
from (select intro_webinar from public.prephub_autopilot_settings limit 1) a
where b.kind = 'webinar' and b.webinar_id is null;
