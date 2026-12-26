-- "Forgot your code?" A buyer types their name and email. Approved: a fresh code goes to the phone on file. Not yet: their loan officer is told.
create table ft_code_asks (id bigint generated always as identity primary key, lead_id uuid references prephub_leads(id) on delete cascade, who text not null, ip text not null, outcome text not null, alerted boolean not null default false, at timestamptz not null default now());
create index on ft_code_asks (who, at); create index on ft_code_asks (ip, at); create index on ft_code_asks (lead_id, at);
alter table ft_code_asks enable row level security; revoke all on ft_code_asks from anon, authenticated; grant all on ft_code_asks to service_role;

create function ft_code_lookup(p_first text, p_last text, p_email text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lead', l.id, 'first', l.first_name, 'last', l.last_name, 'phone', l.phone, 'email', l.email, 'client', c.id, 'until', c.code_expires_at,
      'approved', coalesce(c.code_expires_at > now(), false) or coalesce(m.approved_at > now() - interval '90 days', false), 'ended', c.id is not null or m.approved_at is not null,
      'officer', (select jsonb_build_object('name', w.owner_name, 'email', w.contact_email) from public.ws_workspaces w where w.id = private.ml_ws()))
    from public.prephub_leads l left join private.ml_clients m on m.lead_id = l.id left join public.ft_clients c on c.lead_id = l.id and not c.sample
    where lower(btrim(l.email)) = lower(btrim(p_email)) and p_email like '%@%'
      and regexp_replace(lower(l.last_name), '[^[:alnum:]]', '', 'g') = regexp_replace(lower(p_last), '[^[:alnum:]]', '', 'g') and regexp_replace(lower(p_last), '[^[:alnum:]]', '', 'g') <> ''
      and split_part(lower(btrim(l.first_name)), ' ', 1) = split_part(lower(btrim(p_first)), ' ', 1)
    order by (coalesce(c.code_expires_at > now(), false) or coalesce(m.approved_at > now() - interval '90 days', false)) desc, l.created_at desc limit 1 $$;
revoke all on function ft_code_lookup(text, text, text) from public, anon, authenticated; grant execute on function ft_code_lookup(text, text, text) to service_role;
