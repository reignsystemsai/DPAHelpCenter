-- Webinar prep alert now texts Doug (once per webinar, 7 days out) through doug-business-alerts.
alter table public.doug_business_alerts drop constraint if exists doug_business_alerts_kind_check;
alter table public.doug_business_alerts add constraint doug_business_alerts_kind_check
  check (kind in ('completed','blocked','failed','approval_needed','hot_lead','phil_reply','daily_status','reminder'));

create or replace function private.doug_webinar_prep_alert() returns void
language plpgsql security definer set search_path to '' as $$
declare b record; today date := (now() at time zone 'America/New_York')::date; m date; occ date; ingest text; k text;
begin
  select decrypted_secret into ingest from vault.decrypted_secrets where name = 'doug_business_alerts_ingest_key';
  for b in select * from private.doug_calendar_blocks where active and kind = 'webinar' and prep_days > 0 loop
    for i in 0..1 loop
      m := (date_trunc('month', today) + make_interval(months => i))::date;
      occ := (m + interval '1 month' - interval '1 day')::date;
      while extract(dow from occ) <> b.weekday loop occ := occ - 1; end loop;
      k := 'webinar-prep:' || occ;
      if occ - b.prep_days = today and occ >= b.from_date and (b.to_date is null or occ <= b.to_date)
         and not exists (select 1 from public.doug_business_alerts where event_key = k) then
        if ingest is not null then
          perform net.http_post(
            url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/doug-business-alerts',
            headers := jsonb_build_object('Content-Type','application/json','x-business-alerts-key',ingest),
            body := jsonb_build_object('event_key',k,'kind','reminder','source','Calendar',
              'summary','Live webinar ' || to_char(occ,'Dy Mon DD') || ' at 7 PM is 7 days out.',
              'next_step','Get ready: slides (upload in Calendar), giveaway, links, talk track.'),
            timeout_milliseconds := 25000);
        else
          insert into public.doug_business_alerts (event_key, kind, source, summary, next_step, sms_status)
          values (k, 'reminder', 'Calendar', 'Live webinar ' || to_char(occ,'Dy Mon DD') || ' at 7 PM is 7 days out.',
            'Get ready: slides (upload in Calendar), giveaway, links, talk track.', 'logged');
        end if;
      end if;
    end loop;
  end loop;
end $$;
