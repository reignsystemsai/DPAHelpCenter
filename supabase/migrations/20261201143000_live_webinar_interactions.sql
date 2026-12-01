alter table public.webinar_live_rooms add column activity jsonb not null default '{}'::jsonb;
alter table public.webinar_live_rooms add column activity_version bigint not null default 0;
alter table public.webinar_live_rooms add column next_session_id uuid;
