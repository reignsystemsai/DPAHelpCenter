create or replace function private.prephub_owner_test_alert_allowed(p_lead public.prephub_leads)
returns boolean language sql stable set search_path='' as $$
 select private.prephub_e164(p_lead.phone)='+16892828783'
  and lower(btrim(p_lead.first_name)) in ('doug','douglas')
  and (
    (
      lower(btrim(p_lead.email)) ~ '^drtglobal([+]doug[a-z0-9._-]+)?@gmail[.]com$'
      and lower(btrim(p_lead.last_name)) ~ '^testrun[0-9]+([_-][a-z0-9._-]+)?$'
      and p_lead.created_at between '2026-12-04 17:22 America/New_York'::timestamptz
        and '2026-12-04 20:00 America/New_York'::timestamptz
    )
    or (
      lower(btrim(p_lead.email)) in ('drtglobal+doug75@gmail.com','drtglobal+doug100@gmail.com')
      and lower(btrim(p_lead.last_name)) ~ '^testrun(75|100)-[a-z0-9._-]+$'
      and p_lead.assessment#>>'{test_cohort,source}'='scheduled-production-test'
      and p_lead.assessment#>>'{test_cohort,is_test}'='true'
    )
  )
$$;
