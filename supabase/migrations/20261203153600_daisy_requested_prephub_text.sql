create or replace function public.prephub_daisy_can_text(p_lead uuid,p_phone text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.prephub_sms_release where singleton and activated_at is not null)
     and exists(select 1 from public.prephub_autopilot_settings where id and not paused and calls_released)
     and private.prephub_sms_can_send(p_lead,p_phone);
$$;

create or replace function public.prephub_daisy_queue_login_text(p_action uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare client record;
begin
  select a.lead_id,private.prephub_e164(l.phone) as phone into client
  from public.daisy_crm_actions a join public.prephub_leads l on a.lead_id=l.id
  join public.prephub_autopilot_jobs job
    on job.id::text=a.payload->>'autopilot_job_id' and job.lead_id=l.id and job.channel='call'
  where a.id=p_action and a.kind='call' and a.status='submitted'
    and a.created_at>now()-interval '30 minutes'
    and not coalesce(a.payload->>'test_only','false')='true'
    and private.prephub_e164(a.payload #>> '{recipient,phone}')=private.prephub_e164(l.phone);
  if not found or not coalesce(public.prephub_daisy_can_text(client.lead_id,client.phone),false) then return false; end if;
  insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,context)
  values(client.lead_id,client.phone,'daisy-login:'||p_action,'manual',now(),now()+interval '1 day',
    jsonb_build_object('body','Here is the PREPHUB sign-in link you requested: https://www.dpahelpcenter.com/prephub/','call_action_id',p_action))
  on conflict (event_key) do nothing;
  return true;
end;
$$;
revoke all on function public.prephub_daisy_can_text(uuid,text), public.prephub_daisy_queue_login_text(uuid) from public,anon,authenticated;
grant execute on function public.prephub_daisy_can_text(uuid,text), public.prephub_daisy_queue_login_text(uuid) to service_role;
