create table private.prephub_live_signup_limits (
  bucket timestamptz not null,
  visitor text not null,
  requests integer not null,
  primary key(bucket,visitor)
);

create function public.reserve_public_prephub_live(
  p_webinar uuid,p_event timestamptz,p_email text,p_first text,p_question text,p_instagram boolean,p_visitor text
) returns jsonb language plpgsql set search_path='' as $$
declare
  contact_id uuid;
  attendance public.webinar_registrations%rowtype;
  hits integer;
  entry_source text:=case when p_instagram then 'Instagram · PREPHUB Live' else 'PREPHUB Live registration' end;
  local_start timestamp:=p_event at time zone 'America/New_York';
begin
  if p_event<=now() or p_event>now()+interval '35 days'
     or local_start::time<>time '19:00' or extract(isodow from local_start)<>2
     or extract(month from local_start+interval '7 days')=extract(month from local_start)
     or not exists(select from public.prephub_autopilot_settings where id and intro_webinar=p_webinar)
     or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or char_length(btrim(p_first)) not between 1 and 80 or p_visitor !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('error','invalid_registration');
  end if;

  delete from private.prephub_live_signup_limits where bucket<now()-interval '1 day';
  insert into private.prephub_live_signup_limits(bucket,visitor,requests)
  values(date_trunc('hour',now()),p_visitor,1)
  on conflict(bucket,visitor) do update set requests=private.prephub_live_signup_limits.requests+1
  returning requests into hits;
  if hits>20 then return jsonb_build_object('error','registration_limit'); end if;

  perform pg_advisory_xact_lock(hashtextextended(lower(p_email),0));
  select * into attendance from public.webinar_registrations
  where webinar_id=p_webinar and session_at=p_event and source='prephub-live' and lower(email)=lower(p_email)
  order by created_at limit 1;
  if found then return jsonb_build_object('id',attendance.id,'lead_id',attendance.lead_id,'duplicate',true); end if;

  select l.id into contact_id
  from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
  where lower(l.email)=lower(p_email) and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  order by (l.user_id is not null) desc,l.updated_at desc,l.id limit 1;

  if contact_id is null and not exists(select from public.prephub_leads where lower(email)=lower(p_email)) then
    insert into public.prephub_leads(lead_id,email,first_name,route,assessment)
    values('DPA-'||gen_random_uuid(),lower(p_email),btrim(p_first),'webinar',
      jsonb_build_object('source',entry_source,'utm_source',case when p_instagram then 'instagram' else '' end,
        'campaign','PREPHUB Live','public_webinar_registration',true))
    returning id into contact_id;
  end if;

  insert into public.webinar_registrations(webinar_id,lead_id,email,first_name,session_at,source,tracking,access_token)
  values(p_webinar,contact_id,lower(p_email),btrim(p_first),p_event,'prephub-live',
    jsonb_build_object('question',left(p_question,500),'entry_source',entry_source,'webinar_sms_opt_in',false),gen_random_uuid())
  returning * into attendance;
  return jsonb_build_object('id',attendance.id,'lead_id',attendance.lead_id,'duplicate',false);
end;
$$;

revoke all on function public.reserve_public_prephub_live(uuid,timestamptz,text,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.reserve_public_prephub_live(uuid,timestamptz,text,text,text,boolean,text) to service_role;
