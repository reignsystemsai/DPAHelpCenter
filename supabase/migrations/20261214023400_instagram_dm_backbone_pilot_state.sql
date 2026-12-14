create table private.instagram_dm_backbone_state (
  contact_id text not null,
  pilot boolean not null,
  fields jsonb not null default '{}'::jsonb,
  follow_up_date date,
  follow_up_subject text,
  primary key (contact_id, pilot),
  check (contact_id ~ '^[0-9]{1,30}$'),
  check (jsonb_typeof(fields) = 'object')
);

-- This service-only request returns the minimum readiness fields for one active email match.
create function public.instagram_dm_backbone_status(p_email text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with matches as (
    select l.id, l.first_name, l.current_readiness_score as score, l.focus_areas
    from public.prephub_leads l
    join public.lead_operations o on o.lead_id = l.id
    where nullif(p_email, '') is not null and lower(btrim(l.email)) = p_email
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  ), unique_match as (
    select * from matches where (select count(*) from matches) = 1 and score between 0 and 100
  )
  select jsonb_build_object(
    'name', first_name,
    'score', score,
    'areaKeys', (
      select coalesce(jsonb_agg(area order by position), '[]'::jsonb)
      from (values
        (1,'credit',array['credit']), (2,'income',array['dti','income']),
        (3,'work',array['employment','job']), (4,'taxes',array['taxes'])
      ) as a(position, area, keys)
      where score < 100 and focus_areas && keys
    )
  )
  from unique_match
$$;

revoke all on function public.instagram_dm_backbone_status(text) from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_status(text) to service_role;

-- Persist the selected state before the first invite, then retrieve it for the next invite.
create function public.instagram_dm_backbone_invite_state(p_contact text, p_pilot boolean, p_state text)
returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if p_state in ('FL','GA') then
    insert into private.instagram_dm_backbone_state as saved(contact_id,pilot,fields)
    values (p_contact,p_pilot,jsonb_build_object('state',p_state))
    on conflict (contact_id,pilot) do update set fields = saved.fields || excluded.fields;
    return p_state;
  end if;
  return (
    select s.fields->>'state' from private.instagram_dm_backbone_state s
    where s.contact_id = p_contact and s.pilot = p_pilot
  );
end;
$$;
revoke all on function public.instagram_dm_backbone_invite_state(text,boolean,text) from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_invite_state(text,boolean,text) to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('prephub-personal-readiness','prephub-personal-readiness',false,2000000,array['image/png'])
on conflict (id) do nothing;
