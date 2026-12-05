-- Keep provider acceptance separate from the later delivery status.
create or replace function private.prephub_owner_cohort_sms_results(p_slot timestamptz)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'lead',case a.sample_no when 1 then 'Doug TestRun100' else 'Doug TestRun75' end,
    'status',coalesce(c.status,q.status,'not sent'),
    'sent',coalesce(q.provider_id is not null,false),
    'delivered',coalesce(c.status='delivered',false),
    'intake_at',l.created_at,
    'twilio_accepted_at',case when c.provider_message_id is not null then c.occurred_at end,
    'seconds_to_acceptance',case when c.provider_message_id is not null then
      round(extract(epoch from c.occurred_at-l.created_at)::numeric,2) end,
    'within_five_minutes',case when c.provider_message_id is not null then
      c.occurred_at between l.created_at and l.created_at+interval '5 minutes' end
  ) order by a.sample_no),'[]'::jsonb)
  from private.prephub_cohort_attempts a
  left join public.prephub_leads l on l.lead_id=a.lead_key
  left join private.prephub_sms_queue q on q.event_key='owner-cohort-intake:'||l.id and q.phone='+16892828783'
  left join public.lead_communications c on c.id=q.id and c.provider='twilio' and c.direction='outbound'
  where a.slot_at=p_slot and a.sample_no in (1,2);
$$;

create or replace function private.prephub_owner_cohort_sms_report()
returns trigger language plpgsql set search_path='' as $$
declare checks text;
begin
  if new.purpose='summary' and new.channel='email' and new.event_key like 'half-hour:%' then
    select string_agg((r->>'lead')||' · sent '||(r->>'sent')||' · delivered '||(r->>'delivered')||
      ' · '||(r->>'status')||' · '||case
        when r->>'seconds_to_acceptance' is null then 'awaiting Twilio acceptance'
        when r->'within_five_minutes'='true'::jsonb then (r->>'seconds_to_acceptance')||'s to acceptance (within 5 min)'
        else (r->>'seconds_to_acceptance')||'s to acceptance (outside 5 min)' end,E'\n') into checks
    from jsonb_array_elements(private.prephub_owner_cohort_sms_results(substring(new.event_key from 11)::timestamptz)) r;
    if checks is not null then
      new.content:=new.content||E'\n\nTEST COHORT TEXTS TO DOUG\n'||checks;
    end if;
  end if;
  return new;
end;
$$;
