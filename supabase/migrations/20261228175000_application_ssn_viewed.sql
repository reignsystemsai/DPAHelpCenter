-- The owner can show a Social Security number in the Manager. Each look is logged.
alter table public.prephub_application_audit
  drop constraint prephub_application_audit_event_check,
  add constraint prephub_application_audit_event_check
    check (event in ('created','saved','resumed','submitted','reviewed','exported','address_used','ssn_viewed'));
