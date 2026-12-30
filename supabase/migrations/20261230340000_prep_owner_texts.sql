-- The "needs a person" and "DPA ready" notices were saved as pending, but nothing sends pending notices. They now go through
-- doug-business-alerts, which texts the owner and records the result. That function sends each event key once.
create function private.prep_text_owner(p_key text, p_summary text, p_next text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if exists (select 1 from public.doug_business_alerts where event_key = p_key) then return; end if;
  perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/doug-business-alerts',
    headers := jsonb_build_object('Content-Type','application/json','x-business-alerts-key',(select decrypted_secret from vault.decrypted_secrets where name = 'doug_business_alerts_ingest_key')),
    body := jsonb_build_object('event_key',p_key,'kind','hot_lead','source','Daisy','urgency','critical','summary',left(p_summary,240),'next_step',left(p_next,160)), timeout_milliseconds := 25000);
end $$;
revoke all on function private.prep_text_owner(text,text,text) from public, anon, authenticated;
do $do$
declare r record; d text; g text;
begin
  foreach g in array array['private.prep_tick()','public.prep_tool(uuid,text,jsonb)'] loop
  d := pg_get_functiondef(g::regprocedure);
  for r in select * from (values
    ('private.prep_tick()', $$  insert into public.doug_business_alerts (event_key,kind,source,summary,next_step,sms_status)
  select 'prep-person:'||coalesce(d.booking,d.follow)||':'||extract(epoch from d.at)::bigint, 'hot_lead', 'Daisy',$$, $$  perform private.prep_text_owner('prep-person:'||coalesce(d.booking,d.follow)||':'||extract(epoch from d.at)::bigint,$$),
    ('private.prep_tick()', $$left('Call '||l.first_name||' at '||l.phone||'.',160), 'pending'$$, $$left('Call '||l.first_name||' at '||l.phone||'.',160))$$),
    ('private.prep_tick()', $$and not private.prephub_report_cohort(l.id)
  on conflict do nothing;$$, $$and not private.prephub_report_cohort(l.id);$$),
    ('public.prep_tool(uuid,text,jsonb)', $$insert into public.doug_business_alerts (event_key,kind,source,summary,next_step,sms_status) values ('prep-ready:'||c.id,'hot_lead','Daisy',left($$, $$perform private.prep_text_owner('prep-ready:'||c.id,left($$),
    ('public.prep_tool(uuid,text,jsonb)', $$left('Call '||l.first_name||' at '||l.phone||'.',160),'pending') on conflict do nothing;$$, $$left('Call '||l.first_name||' at '||l.phone||'.',160));$$)
  ) v(f, was, now_is) where v.f = g loop
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not found once in %: %', r.f, r.was; end if;
    d := replace(d, r.was, r.now_is);
  end loop;
  execute d;
  end loop;
end $do$;
-- The one that never went out.
update public.doug_business_alerts set sms_status = 'failed' where event_key like 'prep-%' and sms_status = 'pending';
