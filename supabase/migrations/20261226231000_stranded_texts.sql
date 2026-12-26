-- A text run that stops partway can no longer leave texts stuck. They are marked after 30 minutes and never sent twice.
do $do$
declare d text := pg_get_functiondef('public.prephub_sms_claim()'::regprocedure); n text;
begin
  n := replace(d, $a$  update private.prephub_sms_queue set status='canceled',detail='Expired before delivery'$a$,
    $b$  update private.prephub_sms_queue set status='uncertain',detail='The send run stopped before this text was confirmed'
    where status='working' and attempted_at<now()-interval '30 minutes';
  update private.prephub_sms_queue set status='canceled',detail='Expired before delivery'$b$);
  if n=d then raise exception 'text queue cleanup not found'; end if;
  execute n;
end $do$;

-- Texts stranded by the missing client ID. Only one is still current and still wanted; the rest are closed without sending.
update private.prephub_sms_queue set status='queued', attempted_at=null, due_at=now(), detail='Trying again after the send fix'
  where id='cd47563b-0080-4335-b521-24f361b4eb44' and status='working' and expires_at>now();
update private.prephub_sms_queue set status='canceled', detail='Never sent: the send run stopped. Too old to send now'
  where status='working' and attempted_at<now()-interval '30 minutes';
