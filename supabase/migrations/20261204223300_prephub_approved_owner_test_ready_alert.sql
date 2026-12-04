create or replace function private.prephub_owner_test_alert_allowed(p_lead public.prephub_leads)
returns boolean language sql stable set search_path='' as $$
 select private.prephub_e164(p_lead.phone)='+16892828783'
  and lower(btrim(p_lead.first_name))='doug' and lower(btrim(p_lead.last_name)) ~ '^testrun[0-9]+$'
  and lower(btrim(p_lead.email)) ~ '^drtglobal([+]doug[0-9]+)?@gmail[.]com$'
  and p_lead.created_at between '2026-12-04 17:22 America/New_York'::timestamptz
    and '2026-12-04 20:00 America/New_York'::timestamptz
$$;
revoke all on function private.prephub_owner_test_alert_allowed(public.prephub_leads) from public,anon,authenticated;

create or replace function private.prephub_hot_lead_content(p_lead uuid,p_signal text,p_opening text)
returns text language sql stable set search_path='' as $$
  select left(coalesce(nullif(btrim(concat_ws(' ',l.first_name,l.last_name)),''),'PREPHUB lead'),55)||' '||
    coalesce(private.prephub_e164(l.phone),'phone unavailable')||' · '||coalesce(l.nurture_state,'state unknown')||
    ' · '||l.current_readiness_score||'% · '||p_signal||' Opener: '||p_opening
  from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
  where l.id=p_lead and o.archived_at is null and o.deleted_at is null and o.purging_at is null
    and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
    and l.lead_id !~* '(^test|[-_]test[-_])'
    and lower(l.first_name)<>all(array['test','qa'])
    and (private.prephub_e164(l.phone) is distinct from '+16892828783' or private.prephub_owner_test_alert_allowed(l))
    and private.prephub_e164(l.phone) is distinct from '+13055189384';
$$;

create or replace function private.prephub_audit_ready_alert()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.current_readiness_score=100 and (tg_op='INSERT' or old.current_readiness_score<>100)
     and coalesce(new.assessment#>>'{manychat,is_test}','false')<>'true'
     and (private.prephub_e164(new.phone) is distinct from '+16892828783' or private.prephub_owner_test_alert_allowed(new))
     and private.prephub_e164(new.phone) is distinct from '+13055189384' then
    perform private.prephub_audit_alert('ready:'||new.id,new.id,'ready','PREPHUB lead reached 100%',
      coalesce(nullif(btrim(concat_ws(' ',new.first_name,new.last_name)),''),'A lead')||
      ' reached 100% PREPHUB readiness. Review their DPA next step in Manager.');
  end if;
  return new;
end;
$$;
