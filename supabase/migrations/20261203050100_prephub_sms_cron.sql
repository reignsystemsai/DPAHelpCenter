select cron.schedule('prephub-sms-minute','* * * * *',$job$
  select net.http_post(
    url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-sms?action=work',
    headers:=jsonb_build_object(
      'Content-Type','application/json',
      'x-prephub-sms-key',(select decrypted_secret from vault.decrypted_secrets where name='prephub_autopilot_worker' limit 1)
    ),
    body:='{}'::jsonb, timeout_milliseconds:=55000
  )
  where exists(select 1 from private.prephub_sms_release where activated_at is not null);
$job$);
