-- The buyer's starting point, only when they typed it themselves. An address from the loan application is looked up when needed and never copied here.
alter table ft_clients add home_address text check (length(home_address) <= 200);
-- The loan side keeps a list of everyone who opens an application. Address lookups belong on it too.
alter table prephub_application_audit drop constraint prephub_application_audit_event_check, add constraint prephub_application_audit_event_check check (event = any (array['created','saved','resumed','submitted','reviewed','exported','address_used']));
