-- What Daisy wrote down on a finish-the-form call: shown on the Started, didn't finish list, and posted to Business Alerts (no text).
create or replace function private.form_finish_note_alert() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  begin
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
    select 'form-finish-note:'||new.id,'hot_lead','Daisy',left(btrim(s.first_name||' '||s.last_name)||' started the form and left. On Daisy''s call: '||left((select string_agg(x,' ') from jsonb_array_elements_text(new.result->'notes') x),500),240),
      left('Call '||s.first_name||' at '||s.phone||'.',160),'logged'
    from public.form_started s where s.form_key = new.form_key on conflict do nothing;
  exception when others then raise warning 'form_finish_note: %', sqlerrm; end;
  return null;
end $$;
revoke all on function private.form_finish_note_alert() from public, anon, authenticated;
drop trigger if exists form_finish_note_alert on private.form_finish_messages;
create trigger form_finish_note_alert after update of ended_at on private.form_finish_messages for each row
  when (old.ended_at is null and new.ended_at is not null and jsonb_array_length(coalesce(new.result->'notes','[]'::jsonb)) > 0 and not new.result ? 'owner_test' and not new.result ? 'stopped')
  execute function private.form_finish_note_alert();

do $$ declare d text := pg_get_functiondef('public.manager_form_started()'::regprocedure); begin
  if d not like '%''notes''%' then
    d := replace(d, '''outcome'',m.result->>''outcome'')', '''outcome'',m.result->>''outcome'',''notes'',m.result->''notes'')');
    if d not like '%''notes''%' then raise exception 'manager_form_started changed shape'; end if;
    execute d;
  end if;
end $$;
