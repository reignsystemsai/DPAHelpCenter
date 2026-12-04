select cron.schedule('prephub-engagement-qc','1,31 * * * *',$job$
  select net.http_post(
    url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-engagement',
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()),
    body:='{}'::jsonb,timeout_milliseconds:=55000
  ) where (now() at time zone 'America/New_York')::time between time '08:00' and time '20:05';
$job$);
