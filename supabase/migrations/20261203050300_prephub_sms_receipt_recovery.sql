create or replace function public.prephub_sms_complete(p_id uuid,p_status text,p_sid text,p_detail text) returns void
language plpgsql security definer set search_path to '' as $$
declare q private.prephub_sms_queue;
begin
  update private.prephub_sms_queue set status=p_status,provider_id=p_sid,detail=left(p_detail,200) where id=p_id and status='working' returning * into q;
  if q.id is null then return; end if;
  insert into public.lead_communications(id,lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata)
  values(q.id,q.lead_id,'sms','outbound','twilio','prephub_sms_'||q.kind,
    (case when q.is_test then 'TEST · ' else '' end)||'PREPHUB '||q.kind||' SMS',coalesce(left(p_detail,200),''),
    case when p_status='uncertain' then 'failed' else p_status end,p_sid,jsonb_build_object('sms_queue',q.id,'test',q.is_test))
  on conflict(id) do nothing;
end;
$$;


create or replace function public.prephub_sms_test_context() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id',id,'attempted_at',attempted_at,'status',status,'provider_id',provider_id)
  from private.prephub_sms_queue
  where event_key='doug-sms-acceptance-v1' and is_test and phone='+16892828783';
$$;
revoke all on function public.prephub_sms_test_context() from public, anon, authenticated;
grant execute on function public.prephub_sms_test_context() to service_role;
