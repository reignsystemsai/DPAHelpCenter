-- Someone who texts us but is not signed up for texts gets the answer about their call by email instead.
do $do$
declare d text; o text;
begin
  d := pg_get_functiondef('public.call_reply_finish'::regproc); o := d;
  d := replace(d, $a$        how := 'text';
      end if;$a$, $b$        how := 'text';
      elsif exists (select from private.call_checks c where c.id = r.check_id and c.email ~ '@') then
        update private.prephub_sms_threads set pending_since = null where lead_id = r.lead_id and last_inbound_at <= r.said_at + interval '5 seconds';
        how := 'email_instead';
      end if;$b$);
  if d = o then raise exception 'call_reply_finish changed, stop'; end if;
  execute d;
end $do$;
