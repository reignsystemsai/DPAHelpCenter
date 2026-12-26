-- Daisy on text, test version: look a person up by phone, and keep made-up test conversations. Nothing here sends a text.
create table private.daisy_text_tests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  results jsonb not null default '[]'::jsonb
);
alter table private.daisy_text_tests enable row level security;
revoke all on private.daisy_text_tests from public, anon, authenticated;

create function public.daisy_text_test_claim(p_id uuid) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  update private.daisy_text_tests set claimed_at = now() where id = p_id and claimed_at is null and created_at > now() - interval '10 minutes';
  return found;
end $$;
create function public.daisy_text_test_save(p_id uuid, p_result jsonb) returns void language sql security definer set search_path to '' as $$
  update private.daisy_text_tests set results = results || jsonb_build_array(p_result) where id = p_id and claimed_at is not null;
$$;

-- Everything Daisy may know about the person texting. No scores, balances, addresses or messages.
create function public.daisy_text_person(p_phone text) returns jsonb language sql stable security definer set search_path to '' as $$
  with n as (select right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10) ph),
  who as (
    select s.*, coalesce(o.application_submitted_at, a.submitted_at) submitted, coalesce(o.preapproval_received, false) pre
    from n join public.prephub_autopilot_snapshot s on right(regexp_replace(s.phone, '\D', '', 'g'), 10) = n.ph
    left join public.lead_operations o on o.lead_id = s.id left join public.prephub_applications a on a.lead_id = s.id
    where length(n.ph) = 10 and s.archived_at is null and s.deleted_at is null and s.purging_at is null
    order by s.created_at desc limit 1),
  calls as (
    select min(b.starts_at) filter (where b.starts_at > now()) coming,
      max(b.starts_at) filter (where b.starts_at < now() - interval '30 minutes' and b.first_connected_at is null and b.picked_up_at is null) missed,
      max(b.starts_at) filter (where b.first_connected_at is not null or b.picked_up_at is not null) talked
    from n join public.ws_bookings b on right(regexp_replace(b.client_phone, '\D', '', 'g'), 10) = n.ph
    where length(n.ph) = 10 and b.canceled_at is null and b.status <> 'canceled')
  select coalesce((select jsonb_build_object('found', true, 'first_name', w.first_name, 'track', w.nurture_track, 'section', w.next_section,
      'areas_left', coalesce((select jsonb_agg(t.task_key order by t.position) from public.preparation_tasks t where t.lead_id = w.id and not t.completed), '[]'::jsonb),
      'logged_in', w.claimed_at is not null, 'app_started', coalesce(w.app_started, false), 'app_submitted', w.submitted is not null, 'preapproved', w.pre,
      'reports', (select count(distinct r.bureau) from public.prephub_credit_reports r where r.lead_id = w.id)) from who w), '{"found":false}'::jsonb)
    || jsonb_build_object('next_call_at', c.coming, 'missed_call_at', case when c.missed > coalesce(c.talked, '-infinity') and c.missed > now() - interval '14 days' then c.missed end,
      'team_texted_at', (select max(x.created_at) from public.ws_texts x, n where x.direction = 'out' and length(n.ph) = 10 and right(regexp_replace(x.client_phone, '\D', '', 'g'), 10) = n.ph),
      'stopped', exists (select 1 from private.prephub_sms_suppression s, n where s.stopped and length(n.ph) = 10 and right(regexp_replace(s.phone, '\D', '', 'g'), 10) = n.ph))
  from calls c;
$$;
revoke all on function public.daisy_text_test_claim(uuid), public.daisy_text_test_save(uuid, jsonb), public.daisy_text_person(text) from public, anon, authenticated;
grant execute on function public.daisy_text_test_claim(uuid), public.daisy_text_test_save(uuid, jsonb), public.daisy_text_person(text) to service_role;
