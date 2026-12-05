create table private.prephub_sms_path_stems (
  stem text primary key,
  suffix integer not null check (suffix >= 1)
);
create table private.prephub_sms_paths (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z]{1,24}-[a-z](-[1-9][0-9]{0,5})?$'),
  created_at timestamptz not null default now()
);
alter table private.prephub_sms_path_stems enable row level security;
alter table private.prephub_sms_paths enable row level security;
revoke all on private.prephub_sms_path_stems,private.prephub_sms_paths from public,anon,authenticated;

create function public.prephub_allocate_sms_path(p_lead uuid,p_stem text)
returns text language plpgsql security definer set search_path='' as $$
declare existing text; n integer; candidate text;
begin
  if p_stem is null or p_stem !~ '^[a-z]{1,24}-[a-z]$' then
    raise exception 'Invalid personal path';
  end if;
  perform 1 from public.prephub_leads where id=p_lead for update;
  if not found then return null; end if;
  select slug into existing from private.prephub_sms_paths where lead_id=p_lead;
  if existing is not null then return existing; end if;
  insert into private.prephub_sms_path_stems as paths(stem,suffix) values(p_stem,1)
    on conflict(stem) do update set suffix=paths.suffix+1
    returning suffix into n;
  candidate:=p_stem||case when n=1 then '' else '-'||n::text end;
  insert into private.prephub_sms_paths(lead_id,slug) values(p_lead,candidate);
  return candidate;
end;
$$;

create function public.prephub_resolve_sms_path(p_slug text)
returns uuid language sql stable security definer set search_path='' as $$
  select lead_id from private.prephub_sms_paths where slug=p_slug;
$$;
revoke all on function public.prephub_allocate_sms_path(uuid,text),public.prephub_resolve_sms_path(text)
  from public,anon,authenticated;
grant execute on function public.prephub_allocate_sms_path(uuid,text),public.prephub_resolve_sms_path(text)
  to service_role;
