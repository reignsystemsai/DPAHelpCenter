-- 20261226200000 never applied; this is the same thing under a new name.
-- The script that goes with a slide file is kept next to it, for managers only.
update storage.buckets set allowed_mime_types = array_append(allowed_mime_types, 'application/json') where id = 'webinar-slides' and not 'application/json' = any(allowed_mime_types);
-- A room to rehearse in. Clients are never sent a link to it.
insert into public.webinars (id, title, status, mode, frequency, always_on, start_minute, timezone, duration_minutes, host_name, host_title, description, cta_text, cta_url, registration_path, settings, created_by)
select 'a11ce000-0000-4000-8000-000000000001', 'Practice Room', 'draft', w.mode, w.frequency, false, 0, w.timezone, 60, w.host_name, w.host_title, 'Rehearse here. Clients are never sent a link to this room.', w.cta_text, w.cta_url, '/practice-room', w.settings || '{"timed_buttons":[],"registrations":0}', w.created_by
from public.prephub_autopilot_settings a join public.webinars w on w.id = a.intro_webinar where a.id on conflict (id) do nothing;
