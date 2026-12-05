-- Recover #249 after the original migration identifier collided in production.
-- Replace the formatter safely on environments where the original migration already ran.
-- The half-hour report already excludes the approved cohort from its production metrics.
-- Label that scope without changing the report's accounting or delivery.
create or replace function private.prephub_label_half_hour_results()
returns trigger language plpgsql set search_path='' as $$
begin
  new.content := E'REAL LEAD RESULTS\n' || replace(
    new.content,
    E'\n\nDPA 100% JOURNEY\n',
    E'\n\nREAL LEADS · DPA 100% JOURNEY\n'
  );

  if position(E'\nTEST COHORT\n' in new.content)=0 then
    new.content := new.content || E'\n\nTEST COHORT\nNo scheduled test cohort was recorded for this slot.';
  end if;

  return new;
end;
$$;

revoke all on function private.prephub_label_half_hour_results() from public,anon,authenticated;

create or replace trigger prephub_label_half_hour_results before insert on public.prephub_audit_outbox
for each row when (new.channel='email' and new.purpose='summary' and new.event_key like 'half-hour:%')
execute function private.prephub_label_half_hour_results();
