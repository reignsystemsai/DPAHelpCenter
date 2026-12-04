create function public.prephub_audit_tick()
returns void language plpgsql security definer set search_path='' as $$
declare
  eastern timestamp:=now() at time zone 'America/New_York';
  hour integer:=extract(hour from eastern)::int;
  mode text;
begin
  if extract(minute from eastern)=0 and hour between 7 and 20 then
    mode:=case when hour=7 then 'full' when hour=8 then 'summary' else 'light' end;
    perform public.prephub_run_audit(mode);
    if hour=8 and extract(isodow from eastern)=1 then perform public.prephub_audit_learn(); end if;
    perform public.prephub_audit_enqueue_steps();
  end if;
  perform net.http_post(
    url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-self-audit',
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()),
    body:='{}'::jsonb,timeout_milliseconds:=55000
  ) where exists(select from public.prephub_audit_outbox where status='pending' and available_at<=now());
end;
$$;
revoke all on function public.prephub_audit_tick() from public,anon,authenticated;
grant execute on function public.prephub_audit_tick() to service_role;

create function public.prephub_audit_learn()
returns jsonb language plpgsql security definer set search_path='' as $$
declare report jsonb;
begin
  with ranked as (
    select c.id,c.lead_id,c.channel,c.template_key,c.occurred_at,
      exists(select from public.prephub_funnel_milestones m where m.lead_id=c.lead_id
        and m.reached_at>c.occurred_at and m.reached_at<c.occurred_at+interval '7 days') moved
    from public.lead_communications c where c.direction='outbound' and c.channel in ('email','call','sms')
      and c.occurred_at>=now()-interval '8 weeks' and c.occurred_at<now()-interval '7 days'
      and c.status in ('sent','delivered','opened','clicked','answered','completed')
      and coalesce(c.metadata->>'test','false')<>'true'
      and c.template_key not like '%owner_forward%'
  ), grouped as (
    select channel,template_key,count(*) as actions,count(*) filter(where moved) as moved_within_week
    from ranked group by channel,template_key
  )
  select jsonb_build_object('evidence',coalesce(jsonb_agg(to_jsonb(grouped)),'[]'::jsonb)) into report from grouped;
  insert into public.prephub_audit_runs(mode,summary) values('weekly',report);
  return report;
end;
$$;
revoke all on function public.prephub_audit_learn() from public,anon,authenticated;
grant execute on function public.prephub_audit_learn() to service_role;

select cron.schedule('prephub-self-audit-eastern','* * * * *','select public.prephub_audit_tick();');
