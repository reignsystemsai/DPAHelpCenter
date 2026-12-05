create table if not exists private.prephub_sms_contact_card_control (
  id boolean primary key default true check (id),
  enabled boolean not null default false
);
alter table private.prephub_sms_contact_card_control enable row level security;
revoke all on private.prephub_sms_contact_card_control from public,anon,authenticated;
insert into private.prephub_sms_contact_card_control(id,enabled) values(true,false) on conflict(id) do nothing;

CREATE OR REPLACE FUNCTION public.prephub_claim_first_sms_contact_card(p_job uuid, p_to text, p_queue text DEFAULT 'sms'::text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with recipient as (
    select q.lead_id,q.phone from private.prephub_sms_queue q
    where p_queue='sms' and q.id=p_job and q.kind<>'owner_forward'
      and public.prephub_sms_dispatch_destination(q.id)=q.phone
    union all
    select j.lead_id,private.prephub_e164(l.phone)
    from public.prephub_autopilot_jobs j join public.prephub_autopilot_snapshot l on l.id=j.lead_id
    where p_queue='webinar' and j.id=p_job and j.status='working'
      and j.channel='sms' and j.step_key like 'webinar-live-%' and j.expires_at>now()
  ), claimed as (
    insert into private.prephub_sms_contact_card(phone,job_id)
    select q.phone,p_job from recipient q
    where q.phone=p_to and q.phone<>'+16892681400'
      and exists(select from private.prephub_sms_contact_card_control v where v.id and v.enabled)
      and private.prephub_sms_can_send(q.lead_id,q.phone)
      and not exists(select from private.prephub_sms_queue previous
        where previous.phone=q.phone and previous.id<>p_job and previous.kind<>'owner_forward'
          and previous.status in ('sent','uncertain'))
      and not exists(select from public.lead_communications c
        join public.prephub_leads lead on lead.id=c.lead_id
        where private.prephub_e164(lead.phone)=q.phone and c.channel='sms' and c.direction='outbound'
          and c.provider_message_id is not null)
    on conflict do nothing returning 1
  )
  select exists(select from claimed);
$function$;
