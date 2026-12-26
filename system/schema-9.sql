-- Where a trip starts and ends, so a changed time can be worked into the same route. And moving several showings at once, all or nothing.
alter table ft_showings add trip jsonb;
create function ft_move(p_agent uuid, p_ids uuid[], p_slots timestamptz[], p_set uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare was jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('ft_move:' || p_agent));
  select jsonb_object_agg(id, status) into was from public.ft_showings where id = any(p_ids) and agent_id = p_agent and status in ('pending','accepted','confirmed');
  if (select count(*) from jsonb_object_keys(coalesce(was, '{}'))) <> cardinality(p_ids) then return false; end if;
  update public.ft_showings set status = 'declined' where id = any(p_ids); -- frees the old hours everywhere first
  update public.ft_showings s set slot = m.slot, status = case when s.id = p_set then 'confirmed' else was->>s.id::text end, answered_at = case when s.id = p_set then now() else s.answered_at end, asked_at = now()
    from unnest(p_ids, p_slots) m(id, slot) where s.id = m.id;
  return true;
exception when unique_violation then return false;
end $$;
revoke all on function ft_move(uuid, uuid[], timestamptz[], uuid) from public, anon, authenticated; grant execute on function ft_move(uuid, uuid[], timestamptz[], uuid) to service_role;
