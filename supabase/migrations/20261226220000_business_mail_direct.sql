-- Business email now arrives straight from the mail host, one message at a time. The Gmail script route is removed.
drop function public.mail_ingest(text, text, jsonb);
drop table private.mail_source;

create function public.mail_receive(p_thread text, p_box text, p_subject text, p_needs boolean, p_message jsonb) returns boolean
language plpgsql security definer set search_path to '' as $$
declare v_at timestamptz := (p_message->>'at')::timestamptz;
begin
  insert into private.mail_threads as t (id, box, from_name, from_email, subject, last_at, needs_reply, messages)
  values (p_thread, p_box, left(coalesce(p_message->>'name', ''), 200), left(coalesce(p_message->>'email', ''), 320), left(coalesce(p_subject, ''), 500),
    v_at, p_needs, jsonb_build_array(p_message))
  on conflict (id) do update set
    from_name = excluded.from_name, from_email = excluded.from_email, last_at = greatest(t.last_at, excluded.last_at), needs_reply = excluded.needs_reply,
    messages = (select jsonb_agg(m order by m->>'at') from (select m from jsonb_array_elements(t.messages || excluded.messages) m order by m->>'at' desc limit 30) k),
    updated_at = now()
    where not t.messages @> jsonb_build_array(jsonb_build_object('mid', p_message->>'mid'));
  return found;
end $$;
revoke all on function public.mail_receive(text, text, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.mail_receive(text, text, text, boolean, jsonb) to service_role;
