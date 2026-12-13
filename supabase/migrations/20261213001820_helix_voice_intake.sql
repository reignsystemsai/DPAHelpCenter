create table private.doug_helix_voice_intake (
  provider_sid text primary key check (provider_sid ~ '^(SM|MM)[A-Fa-f0-9]{32}$'),
  status text not null default 'transcribing' check (status in ('transcribing','queued','failed')),
  ticket_id uuid references private.doug_worker_tickets(id),
  ack_status text check (ack_status in ('accepted','failed','suppressed','unconfirmed')),
  received_at timestamptz not null default now()
);
alter table private.doug_helix_voice_intake enable row level security;

create function public.doug_helix_voice_claim(p_sid text)
returns boolean language sql security definer set search_path='' as $$
  with new_voice as (
    insert into private.doug_helix_voice_intake(provider_sid) values (p_sid)
    on conflict do nothing returning provider_sid
  ) select exists(select 1 from new_voice);
$$;

create function public.doug_helix_voice_queue(p_sid text,p_transcript text)
returns uuid language plpgsql security definer set search_path='' as $$
declare ticket uuid;
begin
  perform 1 from private.doug_helix_voice_intake where provider_sid=p_sid and status='transcribing' for update;
  if not found then return null; end if;
  ticket := private.doug_worker_ticket_intake('voice',p_sid,'gate',p_transcript);
  update private.doug_helix_voice_intake set status='queued',ticket_id=ticket where provider_sid=p_sid;
  return ticket;
end;
$$;

create function public.doug_helix_voice_outcome(p_sid text,p_ack text)
returns void language sql security definer set search_path='' as $$
  update private.doug_helix_voice_intake
  set status=case when status='transcribing' then 'failed' else status end, ack_status=p_ack
  where provider_sid=p_sid and ack_status is null;
$$;

create or replace function public.doug_helix_commands()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(t order by t.created_at desc), '[]'::jsonb)
  from (
    select id,source,request,state,progress,created_at,updated_at
    from private.doug_worker_tickets
    where source in ('sms','voice') or (source='lifestyle' and source_event like 'helix:%')
    order by created_at desc limit 30
  ) t;
$$;

revoke execute on function public.doug_helix_voice_claim(text),public.doug_helix_voice_queue(text,text),
  public.doug_helix_voice_outcome(text,text) from public,anon,authenticated;
grant execute on function public.doug_helix_voice_claim(text),public.doug_helix_voice_queue(text,text),
  public.doug_helix_voice_outcome(text,text) to service_role;
