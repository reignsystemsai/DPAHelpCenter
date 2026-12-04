create or replace function private.prephub_report_cohort(p_lead uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from public.prephub_leads l where l.id=p_lead and l.created_at between
  '2026-12-04 17:19 America/New_York'::timestamptz and '2026-12-04 20:00 America/New_York'::timestamptz
  and lower(btrim(l.email)) ~ '^drtglobal([+][a-z0-9._-]+)?@gmail[.]com$')
$$;
create table private.prephub_builder_status (
 key text primary key,title text not null,state text not null,proof text not null,position integer not null,
 updated_at timestamptz not null default now()
);
alter table private.prephub_builder_status enable row level security;
revoke all on private.prephub_builder_status from public,anon,authenticated;
insert into private.prephub_builder_status(key,title,state,proof,position) values
('cloud','Codex Cloud dispatcher','Blocked','Codex Cloud opened a ChatGPT sign-in page. No Cloud task IDs yet. Owner must sign in and authorize the selected GitHub repositories.',0),
('alerts','Hot-lead alert email and owner test intake','In progress','Parallel builder changed the owner mail target to drtglobal@gmail.com and is verifying the new 100% test.',1),
('repeat','Repeat-buyer intake capture','Done-verified','Production homepage No path requests location and preserves first_home=no. Intake-path regression test passed.',2),
('entry','One-tap PREPHUB sign-in','In progress','PR #142 merged. Shared browser session key and welcome-link delivery deployed; production redirect verification is underway.',3),
('email-next','Timed email-only next step','In progress','A parallel builder is making the approved day-2 email visible and timed before it is due.',4),
('webinar','DPA webinar in DPA welcome','In progress','A parallel builder prepared the configured, tracked DPA webinar link patch.',5),
('ci','Supabase deploy and GitHub guard checks','In progress','A parallel builder is preparing the deployment workflow. The Supabase repository secret and Codex Cloud login remain owner steps.',6),
('resend','Resend native tracking','Blocked','API recheck 49303 returned both switches off. In Resend Domains, open mail.dpahelpcenter.com > Configuration and turn on Open Tracking and Click Tracking.',7)
on conflict(key) do nothing;
