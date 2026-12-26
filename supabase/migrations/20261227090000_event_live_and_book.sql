-- PREPHUB Live: "we're live" once Doug is in the room, and a way to book a call the morning after.
do $do$
declare d text; o text;
begin
  d := pg_get_functiondef('private.prephub_live_slots'::regproc);
  d := replace(d, $a$('hourSms','sms',p_event,time '18:00','in'))$a$, $b$('hourSms','sms',p_event,time '18:00','in'),
    ('liveSms','sms',p_event,time '19:00','in'), ('liveEmail','email',p_event,time '19:00','in'))$b$);
  d := replace(d, $a$case when v.piece = 'hourSms' then$a$, $b$case when v.piece in ('hourSms','liveSms','liveEmail') then$b$);
  if position($b$'liveEmail','email'$b$ in d) = 0 or position($b$'hourSms','liveSms'$b$ in d) = 0 then raise exception 'slots changed, stop'; end if;
  execute d;

  d := pg_get_functiondef('public.prephub_live_due'::regproc);
  -- The night-of email is allowed on top of the morning one.
  d := replace(d, $a$and (t.channel = 'sms' or not exists (select 1 from private.prephub_live_deliveries x$a$, $b$and (t.channel = 'sms' or t.piece = 'liveEmail' or not exists (select 1 from private.prephub_live_deliveries x$b$);
  -- Only while the room is really live, only to people who aren't in it yet, and by email only when they don't get texts.
  d := replace(d, $a$      -- Invites give way to a busy week.$a$, $b$      and (t.piece not in ('liveSms','liveEmail') or not private.event_came(l.id, d.event_date) and exists (select 1 from public.prephub_autopilot_settings a join public.webinar_live_rooms w on w.webinar_id = a.intro_webinar where a.id and w.state = 'live'))
      and (t.piece <> 'liveEmail' or not (private.prephub_sms_can_send(l.id, l.e164) and private.form_finish_hours('text', l.zip) and not private.prephub_live_spot_tagged(l.assessment)))
      -- Invites give way to a busy week.$b$);
  d := replace(d, $a$jsonb_build_object('id',i.id,'event',i.event_date,$a$, $b$jsonb_build_object('id',i.id,'lead',i.lead_id,'call',i.piece in ('came','after') and private.event_can_book(i.lead_id),'event',i.event_date,$b$);
  if position($b$t.piece = 'liveEmail' or not exists$b$ in d) = 0 or position('w.state = ''live''' in d) = 0 or position('event_can_book' in d) = 0 then raise exception 'sender changed, stop'; end if;
  -- Nobody with a call already coming up is asked to book one.
  create function private.event_can_book(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $f$
    select not exists (select 1 from private.doug_live_bookings b where b.lead_id = p_lead and b.completed_at is null and b.slot > now() and not private.call_closed(b.id, b.slot))
      and not exists (select 1 from public.ws_bookings b where b.source_ref = p_lead::text and b.status in ('booked','confirmed') and b.starts_at > now());
  $f$;
  revoke all on function private.event_can_book(uuid) from public, anon, authenticated;
  execute d;

  d := pg_get_functiondef('private.event_email_ok'::regproc); o := d;
  d := replace(d, $a$p_piece in ('win','tomorrowin','todayin')$a$, $b$p_piece in ('win','tomorrowin','todayin','liveEmail')$b$);
  if d = o then raise exception 'email rule changed, stop'; end if;
  execute d;
end $do$;
