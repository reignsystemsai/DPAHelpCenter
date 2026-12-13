-- Use the same hour and the same audit as the existing scheduler. The audit's
-- unique hour receipt prevents a duplicate alert, ticket or chat reply.
create function public.doug_render_cody_hourly(p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  hour_end timestamptz := date_trunc('hour', statement_timestamp());
  hour_key text := 'cody-dot-hour-' || to_char(hour_end at time zone 'UTC','YYYYMMDDHH24');
  ticket_id uuid;
  audit_score integer;
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  if not exists (select 1 from private.doug_agent_skill_sheets where agent_id='cody') then
    return jsonb_build_object('status','blocked');
  end if;

  perform private.cody_dot_audit_hour(hour_end);
  select a.score into audit_score from private.cody_dot_audit_hours a where a.hour_ending=hour_end;
  select t.id into ticket_id from private.doug_worker_tickets t
  where t.source='lifestyle' and t.source_event=hour_key and t.assigned_agent='cody' and t.state='completed';
  if ticket_id is null or audit_score is null then return jsonb_build_object('status','blocked'); end if;
  return jsonb_build_object('status','completed','ticket_id',ticket_id,'hour_ending',hour_end,'score',audit_score);
end;
$$;
revoke all on function public.doug_render_cody_hourly(text) from public, anon, authenticated;
grant execute on function public.doug_render_cody_hourly(text) to service_role;
notify pgrst, 'reload schema';
