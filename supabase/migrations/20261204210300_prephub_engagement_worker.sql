create table private.prephub_engagement_touch (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  channel text not null check(channel in ('email','sms','call')),
  action_id uuid not null,
  held_at timestamptz not null default now()
);
alter table private.prephub_engagement_touch enable row level security;

create function public.prephub_engagement_reserve_touch(p_lead uuid,p_channel text,p_action uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare touch_id uuid;
begin
  if p_channel not in ('email','sms','call') then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_lead::text,789));
  if exists(select from public.lead_communications c where c.lead_id=p_lead and c.channel in ('email','sms','call')
      and c.direction='outbound' and c.provider_message_id is not null and c.occurred_at>now()-interval '24 hours'
      and c.template_key not like '%owner_forward%')
   or exists(select from public.daisy_crm_actions a where a.lead_id=p_lead and a.kind='call'
      and a.id<>p_action and a.executed_at>now()-interval '24 hours'
      and a.status in ('executing','submitted','completed','needs_review','failed'))
   then return false; end if;

  insert into private.prephub_engagement_touch(lead_id,channel,action_id)
  values(p_lead,p_channel,p_action)
  on conflict(lead_id) do update set channel=excluded.channel,action_id=excluded.action_id,held_at=now()
  where private.prephub_engagement_touch.held_at<=now()-interval '24 hours'
  returning action_id into touch_id;

  return touch_id=p_action or exists(select from private.prephub_engagement_touch h
    where h.lead_id=p_lead and h.channel=p_channel and h.action_id=p_action);
end;
$$;
revoke all on function public.prephub_engagement_reserve_touch(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.prephub_engagement_reserve_touch(uuid,text,uuid) to service_role;

create function public.prephub_engagement_sms_touch(p_job uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare job private.prephub_sms_queue%rowtype;
begin
  select * into job from private.prephub_sms_queue where id=p_job and status='working';
  if not found then return false; end if;
  if job.kind='owner_forward' or job.is_test
    or (job.kind='manual' and not coalesce((job.context->>'audit_guard')::boolean,false) and not job.context ? 'call_action_id') then
    return true;
  end if;
  return public.prephub_engagement_reserve_touch(job.lead_id,'sms',job.id);
end;
$$;
revoke all on function public.prephub_engagement_sms_touch(uuid) from public,anon,authenticated;
grant execute on function public.prephub_engagement_sms_touch(uuid) to service_role;

create function public.prephub_engagement_first_touch()
returns integer language plpgsql security definer set search_path='' as $$
declare inserted integer;
begin
  insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content,available_at)
  select 'first-touch:'||l.id,l.id,'email','next_step',
    case when l.nurture_track='dpa' then 'Your next step with DPA Help Center' else 'Open your PREPHUB plan' end,
    case when l.nurture_track='dpa' then 'Thanks for reaching out. You can open the application when you are ready.'
      else 'Thanks for reaching out. Open PREPHUB to see your current plan and where to start.' end,now()
  from public.prephub_autopilot_snapshot l
  where l.created_at between now()-interval '24 hours' and now()-interval '2 minutes'
    and l.lead_id !~* '(^test|[-_]test[-_])' and lower(l.first_name) not in ('test','qa')
    and lower(l.email) not in ('info@dpahelpcenter.com','drtglobal@gmail.com')
    and coalesce(private.prephub_e164(l.phone),'') not in ('+16892828783','+13055189384')
    and public.prephub_audit_allowed_email(l.id)
    and not exists(select from public.lead_communications c where c.lead_id=l.id and c.direction='outbound'
      and c.channel in ('email','sms','call') and c.provider_message_id is not null)
    and not exists(select from public.daisy_crm_actions a where a.lead_id=l.id and a.kind='call' and a.executed_at is not null)
    and not exists(select from public.prephub_audit_outbox o where o.lead_id=l.id and o.purpose in ('consent','next_step') and o.status in ('pending','sending','sent','needs_review'))
  order by l.created_at desc limit 6
  on conflict(event_key,channel) do nothing;
  get diagnostics inserted=row_count;
  return inserted;
end;
$$;
revoke all on function public.prephub_engagement_first_touch() from public,anon,authenticated;
grant execute on function public.prephub_engagement_first_touch() to service_role;

create function public.prephub_engagement_tick()
returns void language plpgsql security definer set search_path='' as $$
declare eastern timestamp:=now() at time zone 'America/New_York';
begin
  perform public.prephub_engagement_first_touch();
  if extract(minute from eastern)=1 and extract(hour from eastern) between 8 and 20 then
    perform net.http_post(
      url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-engagement',
      headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()),
      body:='{}',timeout_milliseconds:=55000
    );
  end if;
end;
$$;
revoke all on function public.prephub_engagement_tick() from public,anon,authenticated;
grant execute on function public.prephub_engagement_tick() to service_role;
