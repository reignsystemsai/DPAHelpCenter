-- Same content as 20261230340000_manager_mail_send.sql, which never ran: another release used that number moments earlier.
-- Emails the owner sends from info@dpahelpcenter.com are kept in the same conversation as the ones that come in.
create or replace function public.mail_thread_for_reply(p_id text) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('box', t.box, 'subject', t.subject, 'messages', t.messages) from private.mail_threads t where t.id = p_id;
$$;

create or replace function public.mail_sent(p_thread text, p_subject text, p_to text, p_name text, p_message jsonb) returns boolean
language plpgsql security definer set search_path to '' as $$
declare v_at timestamptz := (p_message->>'at')::timestamptz;
begin
  insert into private.mail_threads as t (id, box, from_name, from_email, subject, last_at, needs_reply, messages, handled_at)
  values (p_thread, 'dpa', left(coalesce(p_name, ''), 200), left(p_to, 320), left(p_subject, 500), v_at, false, jsonb_build_array(p_message), v_at)
  on conflict (id) do update set
    last_at = greatest(t.last_at, excluded.last_at), handled_at = greatest(t.last_at, excluded.last_at),
    messages = (select jsonb_agg(m order by m->>'at') from (select m from jsonb_array_elements(t.messages || excluded.messages) m order by m->>'at' desc limit 30) k),
    updated_at = now()
    where not t.messages @> jsonb_build_array(jsonb_build_object('mid', p_message->>'mid'));
  return found;
end $$;

revoke all on function public.mail_thread_for_reply(text) from public, anon, authenticated;
revoke all on function public.mail_sent(text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.mail_thread_for_reply(text) to service_role;
grant execute on function public.mail_sent(text, text, text, text, jsonb) to service_role;
