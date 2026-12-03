insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('prephub-live-brand','prephub-live-brand',true,204800,array['image/jpeg'])
on conflict (id) do nothing;

create function public.reserve_monthly_prephub_live(
  p_webinar uuid,p_lead uuid,p_event timestamptz,p_question text,p_sms boolean
) returns jsonb language plpgsql set search_path='' as $$
declare
  lead public.prephub_leads%rowtype;
  attendance public.webinar_registrations%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_lead::text||p_event::text,61));
  select l.* into lead from public.prephub_leads l
  left join public.lead_operations o on o.lead_id=l.id
  where l.id=p_lead and l.nurture_track='prephub'
    and o.archived_at is null and o.deleted_at is null;
  if not found then raise exception 'Invitation unavailable' using errcode='P0002'; end if;
  select * into attendance from public.webinar_registrations r
  where r.webinar_id=p_webinar and r.lead_id=p_lead and r.session_at=p_event and r.source='prephub-live'
  limit 1;
  if found then
    return jsonb_build_object('id',attendance.id,'token',attendance.access_token,'duplicate',true);
  end if;
  insert into public.webinar_registrations(webinar_id,lead_id,email,first_name,phone,session_at,source,tracking,access_token)
  values(p_webinar,lead.id,lead.email,coalesce(lead.first_name,''),coalesce(lead.phone,''),p_event,'prephub-live',
    jsonb_build_object('question',left(p_question,500),'webinar_sms_opt_in',p_sms,
      'sms_disclosure','PREPHUB Live reminders, 2026-12-02','sms_consent_recorded_at',now()),gen_random_uuid())
  returning * into attendance;
  return jsonb_build_object('id',attendance.id,'token',attendance.access_token,'duplicate',false);
end;
$$;
revoke all on function public.reserve_monthly_prephub_live(uuid,uuid,timestamptz,text,boolean) from public,anon,authenticated;
grant execute on function public.reserve_monthly_prephub_live(uuid,uuid,timestamptz,text,boolean) to service_role;
