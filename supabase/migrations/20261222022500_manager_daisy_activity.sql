-- Manager → Daisy and every track: Daisy's outbound calls (date and whether a person answered) and which texts a person sent by hand.
create or replace function public.manager_daisy_activity()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'calls', coalesce((select jsonb_agg(jsonb_build_object('id', a.lead_id, 'at', a.created_at,
        'ok', a.result->>'call_status' = 'completed' and coalesce(a.result->>'outcome', '') <> 'voicemail'))
      from public.daisy_crm_actions a where a.kind = 'call' and a.lead_id is not null and a.status = 'completed' and a.result ? 'call_status'), '[]'::jsonb),
    'hand', coalesce((select jsonb_agg(q.id) from private.prephub_sms_queue q where q.kind = 'manual' and q.context ? 'actor'), '[]'::jsonb));
end $$;
revoke all on function public.manager_daisy_activity() from public, anon;
grant execute on function public.manager_daisy_activity() to authenticated;
