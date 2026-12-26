-- PREPHUB Live track: people who came and people who didn't get different emails the next day, a text for people not signed up yet, and wins are shared at the event only.
create or replace function private.event_came(p_lead uuid, p_event date) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from private.prephub_live_joins j join public.prephub_leads a on a.id = j.lead_id, public.prephub_leads l
    where l.id = p_lead and j.event_date = p_event and (a.id = l.id or lower(a.email) = lower(l.email)))
$$;
revoke all on function private.event_came(uuid,date) from public, anon, authenticated;

-- Someone in the list twice counts as signed up on both.
create or replace function private.event_signed_up(p_lead uuid, p_event date) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.webinar_registrations r, public.prephub_leads l where l.id = p_lead and r.source = 'prephub-live' and r.session_at = ((p_event + time '19:00') at time zone 'America/New_York')
    and (r.lead_id = l.id or lower(r.email) = lower(l.email)))
$$;

create or replace function private.prephub_live_slots(p_event date) returns table (piece text, channel text, due_at timestamptz, expires_at timestamptz, side text)
language sql stable set search_path to '' as $$
  select v.piece, v.channel, (v.day + v.at) at time zone 'America/New_York',
    case when v.piece = 'hourSms' then ((v.day + v.at) at time zone 'America/New_York') + interval '40 minutes' else (v.day + 1)::timestamp at time zone 'America/New_York' end, v.side
  from (values
    ('came','email',private.prephub_live_date((p_event - interval '1 month')::date) + 1,time '10:00','came'), ('after','email',private.prephub_live_date((p_event - interval '1 month')::date) + 1,time '10:00','missed'),
    ('onething','email',p_event - 21,time '10:00','all'),
    ('community','email',p_event - 14,time '10:00','out'), ('win','email',p_event - 14,time '10:00','in'),
    ('question','email',p_event - 7,time '10:00','out'), ('friend','email',p_event - 7,time '10:00','in'),
    ('lateinvite','email',case when p_event = date '2026-12-29' then p_event - 2 end,time '14:00','out'),
    ('tomorrowout','email',p_event - 1,time '10:00','out'), ('spotSms','sms',p_event - 1,time '10:00','out'), ('tomorrowin','email',p_event - 1,time '10:00','in'), ('tomorrowSms','sms',p_event - 1,time '10:00','in'),
    ('todayout','email',p_event,time '09:00','out'), ('todayin','email',p_event,time '09:00','in'), ('hourSms','sms',p_event,time '18:00','in')) v(piece,channel,day,at,side)
  where v.day is not null
$$;

do $$
declare d text; o text; n text;
begin
  -- Who gets it: came and missed look at last month's event.
  d := pg_get_functiondef('public.prephub_live_due(boolean)'::regprocedure);
  o := '(t.side = ''all'' or (t.side = ''in'') = private.event_signed_up(l.id, d.event_date))';
  n := '(t.side = ''all'' or t.side in (''in'',''out'') and (t.side = ''in'') = private.event_signed_up(l.id, d.event_date) or t.side in (''came'',''missed'') and (t.side = ''came'') = private.event_came(l.id, private.prephub_live_date((d.event_date - interval ''1 month'')::date)))';
  if position(o in d) = 0 or position('t.piece in (''after'',''lateinvite'')' in d) = 0 then raise exception 'prephub_live_due changed shape'; end if;
  execute replace(replace(d, o, n), 't.piece in (''after'',''lateinvite'')', 't.piece in (''after'',''came'',''lateinvite'')');
  d := pg_get_functiondef('private.event_email_ok(uuid,text,date,text)'::regprocedure);
  if position('p_piece = ''after''' in d) = 0 then raise exception 'event_email_ok changed shape'; end if;
  execute replace(d, 'p_piece = ''after''', 'p_piece in (''after'',''came'')');
  -- The join button now works from 6:50, so someone who joins then counts as there.
  if to_regprocedure('public.prephub_live_guest_attended(uuid,date,uuid,uuid)') is not null then
    d := pg_get_functiondef('public.prephub_live_guest_attended(uuid,date,uuid,uuid)'::regprocedure);
    if position('interval ''5 minutes''' in d) = 0 then raise exception 'prephub_live_guest_attended changed shape'; end if;
    execute replace(d, 'interval ''5 minutes''', 'interval ''10 minutes''');
  end if;
  -- Wins are shared live, so nothing collects them any more.
  d := pg_get_functiondef('public.manager_event_track()'::regprocedure);
  n := regexp_replace(d, '\n\s*''wins'',\(select [^\n]*', '');
  if n = d then raise exception 'manager_event_track changed shape'; end if; execute n;
  d := pg_get_functiondef('public.event_call(uuid,text,jsonb)'::regprocedure);
  n := regexp_replace(d, '\n\s*elsif p_action = ''win''.*?(\n\s*elsif p_action = ''note'')', '\1');
  if n = d then raise exception 'event_call changed shape'; end if; execute n;
end $$;
drop function public.event_win_save(uuid,text,boolean);
drop table private.event_wins;

-- Checked again right before a text leaves.
create or replace function public.event_text_ok(p_delivery uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from private.prephub_live_deliveries d join public.prephub_leads l on l.id = d.lead_id where d.id = p_delivery and d.channel = 'sms' and d.status = 'sending'
    and private.event_signed_up(l.id, d.event_date) = (d.piece <> 'spotSms') and private.prephub_sms_can_send(l.id, private.prephub_e164(l.phone)) and private.form_finish_hours('text', l.zip))
$$;
