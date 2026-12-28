-- What the owner has finished for each application on the way into UWM: { item: time }.
alter table public.prephub_applications add column if not exists uwm_checks jsonb not null default '{}'::jsonb;
