alter table private.doug_worker_tickets add column contacts_sync_request_id bigint;
create index doug_contacts_sync_pending on private.doug_worker_tickets(contacts_sync_request_id)
  where state='running' and contacts_sync_request_id is not null;

create function private.doug_helix_send_contacts_sync()
returns trigger language plpgsql security definer set search_path='' as $$
declare request_id bigint;
begin
  select net.http_post(
    url := 'https://lifestylesix.com/api/internal/google-contacts-sync',
    headers := jsonb_build_object('Content-Type','application/json','x-contacts-sync-key',decrypted_secret),
    body := jsonb_build_object('force',true),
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

-- An AFTER INSERT trigger runs only for a new ticket, so SMS retries or a
-- repeated dashboard submission with the same command ID cannot restart sync.
create trigger doug_helix_contacts_command
after insert on private.doug_worker_tickets
for each row when (
  new.state='queued'
  and (new.source='sms' or (new.source='lifestyle' and new.source_event like 'helix:%'))
  and btrim(new.request) ~* '^sync[[:space:]]+contacts[.!]?$'
)
execute function private.doug_helix_send_contacts_sync();

create function private.doug_helix_reconcile_contacts_sync()
returns void language sql security definer set search_path='' as $$
  update private.doug_worker_tickets t
  set state=case when r.status_code=200 and r.content ~ '"status"[[:space:]]*:[[:space:]]*"synced"'
                   then 'completed' else 'blocked' end,
      progress=case
        when r.status_code=200 and r.content ~ '"status"[[:space:]]*:[[:space:]]*"synced"' then 'Google Contacts synced.'
        when r.status_code=200 and r.content ~ '"status"[[:space:]]*:[[:space:]]*"waiting_for_configuration"'
          then 'Add the Google OAuth production secrets in Lifestyle 6, then connect Google Contacts.'
        when r.status_code=200 and r.content ~ '"status"[[:space:]]*:[[:space:]]*"not_connected"'
          then 'Connect Google Contacts in Lifestyle 6 first.'
        when r.status_code=200 and r.content ~ '"status"[[:space:]]*:[[:space:]]*"sync_in_progress"'
          then 'A Google Contacts sync is already running.'
        when r.status_code=502 and r.content ~ '"status"[[:space:]]*:[[:space:]]*"reconnect_required"'
          then 'Reconnect Google Contacts in Lifestyle 6.'
        else 'Contacts sync did not return a success receipt. Refresh Contacts before retrying.'
      end,
      lease_until=null,updated_at=now()
  from net._http_response r
  where t.state='running' and t.contacts_sync_request_id=r.id
$$;

create or replace function public.doug_helix_commands()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform private.doug_helix_reconcile_contacts_sync();
  return (
    select coalesce(jsonb_agg(t order by t.created_at desc),'[]'::jsonb)
    from (
      select id,source,request,state,progress,created_at,updated_at
      from private.doug_worker_tickets
      where source in ('sms','voice') or (source='lifestyle' and source_event like 'helix:%')
      order by created_at desc limit 30
    ) t
  );
end;
$$;

revoke execute on function private.doug_helix_send_contacts_sync(),private.doug_helix_reconcile_contacts_sync()
from public,anon,authenticated,service_role;

select cron.alter_job(jobid,schedule:='0 12 * * *')
from cron.job where jobname='lifestyle-google-contacts-sync';

select cron.schedule('helix-google-contacts-reconcile','3,33 * * * *',
  'select private.doug_helix_reconcile_contacts_sync()');
