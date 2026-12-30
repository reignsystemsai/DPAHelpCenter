-- A client asked Daisy for a person and nobody picked up: the notice was saved as pending and never sent. It is texted to the owner now.
do $do$
declare d text := pg_get_functiondef('public.welcome_call(uuid,text,jsonb)'::regprocedure); r record;
begin
  for r in select * from (values
    ($$insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status) values ('welcome-call-missed-transfer:'||c.id,'hot_lead','Daisy',left($$, $$perform private.prep_text_owner('welcome-call-missed-transfer:'||c.id,left($$),
    ($$left('Call '||c.first_name||' back at '||c.phone||'.',160),'pending') on conflict do nothing;$$, $$left('Call '||c.first_name||' back at '||c.phone||'.',160));$$)) v(was, now_is) loop
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not found once: %', r.was; end if;
    d := replace(d, r.was, r.now_is);
  end loop;
  execute d;
end $do$;
