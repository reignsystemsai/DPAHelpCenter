-- The DPA Help Center pre-approval letter. The owner fills it in and finalizes it in the Manager, and only then does the client have it.
alter table private.home_files add column letter jsonb;
create table private.letter_sends (id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.prephub_leads(id) on delete cascade, name text not null, email text not null, letter_path text not null, status text not null default 'sending' check (status in ('sending','sent','failed')), provider_id text, created_at timestamptz not null default now());
create index letter_sends_lead on private.letter_sends (lead_id, created_at desc);
alter table private.letter_sends enable row level security; revoke all on private.letter_sends from public, anon, authenticated;

-- What the Manager's form starts with: the last letter, or just their name.
create function public.home_letter_form(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('letter', coalesce(h.letter, jsonb_build_object('names', btrim(concat_ws(' ', nullif(btrim(l.first_name),''), nullif(btrim(l.last_name),''))))), 'final', h.letter_path is not null and h.letter is not null, 'live', h.approved_at is not null and h.not_yet_at is null)
  from public.prephub_leads l left join private.home_files h on h.lead_id = l.id where l.id = p_lead;
$$;
-- A finalized letter. When the client already has one, this takes its place everywhere they see it, and nothing is sent again.
create function public.home_letter_final(p_lead uuid, p_path text, p_name text, p_size integer, p_until date, p_letter jsonb) returns void language plpgsql security definer set search_path to '' as $$
declare was text;
begin
  select letter_path into was from private.home_files where lead_id = p_lead for update;
  insert into private.home_files (lead_id, letter_path, letter_name, letter_type, letter_size, good_until, letter) values (p_lead,p_path,p_name,'application/pdf',p_size,p_until,p_letter)
    on conflict (lead_id) do update set letter_path = excluded.letter_path, letter_name = excluded.letter_name, letter_type = excluded.letter_type, letter_size = excluded.letter_size, good_until = excluded.good_until, letter = excluded.letter, updated_at = now();
  if was is not null then update public.ft_documents set path = p_path, filename = p_name, mime = 'application/pdf', size = p_size, saved_at = now() where path = was and kind = 'pre_approval'; end if;
end $$;
-- The client sends their own letter to a realtor, up to 6 times a day.
create function public.prephub_letter_send(p_lead uuid, p_name text, p_email text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare h private.home_files; i uuid;
begin
  select * into h from private.home_files where lead_id = p_lead and approved_at is not null and not_yet_at is null and letter_path is not null for update;
  if h.lead_id is null then return '{"error":"Your letter isn’t here yet."}'; end if;
  if h.good_until < (now() at time zone 'America/New_York')::date then return '{"error":"Your letter needs a new date. Call us at 1-833-302-8953 and we’ll get you a new one."}'; end if;
  if (select count(*) from private.letter_sends s where s.lead_id = p_lead and s.status <> 'failed' and s.created_at > now() - interval '1 day') >= 6 then return '{"error":"That’s a lot of emails for one day. Try again tomorrow."}'; end if;
  if exists (select 1 from private.letter_sends s where s.lead_id = p_lead and s.email = p_email and s.letter_path = h.letter_path and s.status <> 'failed' and s.created_at > now() - interval '2 minutes') then return '{"error":"We just sent it. Ask them to check their email."}'; end if;
  insert into private.letter_sends (lead_id, name, email, letter_path) values (p_lead, p_name, p_email, h.letter_path) returning id into i;
  return jsonb_build_object('id', i, 'path', h.letter_path, 'type', h.letter_type, 'until', h.good_until);
end $$;
create function public.prephub_letter_sent(p_id uuid, p_provider text) returns void language sql security definer set search_path to '' as $$ update private.letter_sends set status = case when p_provider is null then 'failed' else 'sent' end, provider_id = p_provider where id = p_id; $$;
-- The client's side now also knows when a new letter took the old one's place, and who it last went to.
create or replace function public.prephub_letter(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'applied', exists (select 1 from public.prephub_applications a where a.lead_id = p_lead and a.submitted_at is not null),
    'ready', h.lead_id is not null, 'until', h.good_until, 'path', h.letter_path, 'v', left(md5(h.letter_path), 8),
    'sent', (select jsonb_build_object('name', s.name, 'at', s.created_at) from private.letter_sends s where s.lead_id = h.lead_id and s.letter_path = h.letter_path and s.status = 'sent' order by s.created_at desc limit 1))
  from (select 1) one left join private.home_files h on h.lead_id = p_lead and h.approved_at is not null and h.not_yet_at is null and h.letter_path is not null;
$$;
revoke all on function public.home_letter_form(uuid), public.home_letter_final(uuid,text,text,integer,date,jsonb), public.prephub_letter_send(uuid,text,text), public.prephub_letter_sent(uuid,text) from public, anon, authenticated;
grant execute on function public.home_letter_form(uuid), public.home_letter_final(uuid,text,text,integer,date,jsonb), public.prephub_letter_send(uuid,text,text), public.prephub_letter_sent(uuid,text) to service_role;
