-- Business email in the Manager: one copy of mail sent to the business addresses, readable by the owner only.
create table private.mail_threads (
  id text primary key check (id ~ '^[0-9a-f]{8,32}$'),
  box text not null check (box in ('dpa','ft','leadleve')),
  from_name text not null default '',
  from_email text not null default '',
  subject text not null default '',
  last_at timestamptz not null,
  needs_reply boolean not null default false,
  messages jsonb not null default '[]'::jsonb,
  handled_at timestamptz,
  updated_at timestamptz not null default now()
);
create index mail_threads_last on private.mail_threads (last_at desc);
-- The one Google script allowed to deliver mail. A new script is only noted here until it is approved.
create table private.mail_source (
  aud text primary key,
  email text not null,
  approved boolean not null default false,
  last_seen timestamptz not null default now()
);
alter table private.mail_threads enable row level security;
alter table private.mail_source enable row level security;
revoke all on private.mail_threads, private.mail_source from public, anon, authenticated;

create function private.is_mail_owner() returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.manager_members where user_id = auth.uid() and active and role = 'owner');
$$;
revoke all on function private.is_mail_owner() from public, anon, authenticated;

create function public.manager_mail() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'box', t.box, 'from', coalesce(nullif(t.from_name, ''), t.from_email),
      'subject', t.subject, 'at', t.last_at,
      'needs', t.needs_reply and (t.handled_at is null or t.handled_at < t.last_at)) order by t.last_at desc), '[]'::jsonb)
  from (select * from private.mail_threads order by last_at desc limit 500) t
  where private.is_mail_owner();
$$;
create function public.manager_mail_thread(p_id text) returns jsonb language sql stable security definer set search_path to '' as $$
  select t.messages from private.mail_threads t where t.id = p_id and private.is_mail_owner();
$$;
create function public.manager_mail_handled(p_id text) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if not private.is_mail_owner() then raise exception 'Owner access required'; end if;
  update private.mail_threads set handled_at = now() where id = p_id;
  return found;
end $$;
revoke all on function public.manager_mail(), public.manager_mail_thread(text), public.manager_mail_handled(text) from public, anon;
grant execute on function public.manager_mail(), public.manager_mail_thread(text), public.manager_mail_handled(text) to authenticated;

create function public.mail_ingest(p_aud text, p_email text, p_threads jsonb) returns integer language plpgsql security definer set search_path to '' as $$
declare n integer;
begin
  if not exists (select 1 from public.manager_members m join auth.users u on u.id = m.user_id
    where m.active and m.role = 'owner' and lower(u.email) = p_email) then return -1; end if;
  insert into private.mail_source (aud, email) values (p_aud, p_email)
    on conflict (aud) do update set last_seen = now();
  if not exists (select 1 from private.mail_source where aud = p_aud and email = p_email and approved) then return -1; end if;
  insert into private.mail_threads as m (id, box, from_name, from_email, subject, last_at, needs_reply, messages)
  select x->>'id', x->>'box', left(coalesce(x->>'from_name', ''), 200), left(coalesce(x->>'from_email', ''), 320),
      left(coalesce(x->>'subject', ''), 500), (x->>'last_at')::timestamptz, coalesce((x->>'needs')::boolean, false), x->'messages'
    from jsonb_array_elements(p_threads) x
  on conflict (id) do update set box = excluded.box, from_name = excluded.from_name, from_email = excluded.from_email,
    subject = excluded.subject, last_at = excluded.last_at, needs_reply = excluded.needs_reply, messages = excluded.messages, updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.mail_ingest(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.mail_ingest(text, text, jsonb) to service_role;
