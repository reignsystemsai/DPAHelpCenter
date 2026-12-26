-- The every-minute timer only calls the server when there's work. The weekly mortgage rate and phone alerts now count as work.
select cron.schedule('ft-homebuyers', '* * * * *', $c$
  select net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/ft-homes', body := '{"action":"tick"}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), timeout_milliseconds := 55000)
  where exists (select 1 from public.ft_feeds where active and (loading_since is not null or loaded_at is null or synced_at is null or synced_at < now() - interval '10 minutes'))
     or exists (select 1 from public.ft_showings where status = 'pending' and asked_at < now() - interval '3 hours')
     or exists (select 1 from public.ft_settings where rate_tried is null or rate_tried < now() - interval '6 hours')
     or (exists (select 1 from public.ft_settings where live) and (exists (select 1 from public.ft_approved())
       or (extract(hour from now() at time zone 'America/New_York') between 8 and 20 and exists (select 1 from public.ft_devices where push is not null and not sample and told_at < now() - interval '1 hour')))) $c$);
