create function public.prephub_contacts_broker_key()
returns text language sql stable security definer set search_path='' as $$
  select decrypted_secret from vault.decrypted_secrets
  where name='lifestyle_google_contacts_sync_key' and decrypted_secret ~ '^[A-Za-z0-9_-]{43}$'
  limit 1
$$;
revoke execute on function public.prephub_contacts_broker_key() from public,anon,authenticated;
grant execute on function public.prephub_contacts_broker_key() to service_role;

create or replace function private.doug_helix_send_contacts_sync()
returns trigger language plpgsql security definer set search_path='' as $$
declare request_id bigint;
begin
  select net.http_post(
    url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/google-contacts-relay',
    headers := jsonb_build_object('Content-Type','application/json','x-contacts-sync-key',decrypted_secret),
    body := jsonb_build_object('action','sync','force',true),
    timeout_milliseconds := 55000
  ) into request_id
  from vault.decrypted_secrets where name='lifestyle_google_contacts_sync_key';

  update private.doug_worker_tickets
  set contacts_sync_request_id=request_id,
      state=case when request_id is null then 'blocked' else 'running' end,
      attempts=1, updated_at=now(),
      lease_until=case when request_id is not null then now()+interval '70 minutes' end,
      progress=case when request_id is null then 'Contacts sync is missing its server connection.'
                    else 'Requested a Google Contacts sync.' end
  where id=new.id;
  return null;
end;
$$;

select cron.alter_job(jobid,command:=$contacts_broker$
  select net.http_post(
    url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/google-contacts-relay',
    headers:=jsonb_build_object('Content-Type','application/json','x-contacts-sync-key',decrypted_secret),
    body:=jsonb_build_object('action','sync'),
    timeout_milliseconds:=55000
  ) from vault.decrypted_secrets where name='lifestyle_google_contacts_sync_key';
$contacts_broker$) from cron.job where jobname='lifestyle-google-contacts-sync';
