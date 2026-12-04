create table private.prephub_email_activity (
  token uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  provider_message_id text unique,
  issued_at timestamptz not null default now(),
  opened_at timestamptz,
  clicked_at timestamptz
);
alter table private.prephub_email_activity enable row level security;

create function public.prephub_make_email_activity(p_lead uuid)
returns uuid language sql security definer set search_path='' as $$
  insert into private.prephub_email_activity(lead_id) values(p_lead) returning token;
$$;

create function private.apply_prephub_email_activity(p_token uuid)
returns void language sql set search_path='' as $$
  update public.lead_communications c set
    status=case when m.clicked_at is not null and c.status in ('sent','delivered','opened') then 'clicked'
      when m.opened_at is not null and c.status in ('sent','delivered') then 'opened'
      else c.status end,
    metadata=coalesce(c.metadata,'{}'::jsonb)||jsonb_strip_nulls(jsonb_build_object(
      'prephub_open_seen',case when m.opened_at is not null then true end,
      'prephub_open_at',m.opened_at,'prephub_click_at',m.clicked_at))
  from private.prephub_email_activity m
  where m.token=p_token and c.provider='resend' and c.channel='email'
    and c.lead_id=m.lead_id and c.provider_message_id=m.provider_message_id
    and (m.opened_at is not null or m.clicked_at is not null);
$$;

create function public.prephub_bind_email_activity(p_token uuid,p_message text)
returns void language plpgsql security definer set search_path='' as $$
begin
  update private.prephub_email_activity m set provider_message_id=p_message where token=p_token
    and provider_message_id is null and exists(select from public.lead_communications c where c.lead_id=m.lead_id
      and c.provider='resend' and c.provider_message_id=p_message and c.channel='email');
  perform private.apply_prephub_email_activity(p_token);
end;
$$;

create function public.prephub_observe_email_activity(p_token uuid,p_kind text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_kind not in ('open','click') then return; end if;
  update private.prephub_email_activity set
    opened_at=case when p_kind='open' then coalesce(opened_at,now()) else opened_at end,
    clicked_at=case when p_kind='click' then coalesce(clicked_at,now()) else clicked_at end
  where token=p_token and issued_at>=now()-interval '30 days'
    and (p_kind='open' and opened_at is null or p_kind='click' and clicked_at is null);
  if found then perform private.apply_prephub_email_activity(p_token); end if;
end;
$$;
revoke all on function public.prephub_make_email_activity(uuid),public.prephub_bind_email_activity(uuid,text),public.prephub_observe_email_activity(uuid,text) from public,anon,authenticated;
grant execute on function public.prephub_make_email_activity(uuid),public.prephub_bind_email_activity(uuid,text),public.prephub_observe_email_activity(uuid,text) to service_role;
