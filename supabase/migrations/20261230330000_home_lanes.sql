-- Engaged, not engaged, on hold. Every step from a new client at 100% to the keys follows the same rule:
-- any movement restarts the clock; 24 hours without movement and without a reason starts the follow-ups for that exact step;
-- a reason with a date pauses them until that day. The next follow-up is always the one after the last they got.
alter table private.home_settings add column lanes_since timestamptz not null default now();
alter table private.home_files add column offer_at timestamptz, add column title_at timestamptz, add column title_wait_at timestamptz, add column opened_at timestamptz;
create table private.home_holds (id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.prephub_leads(id) on delete cascade, step integer not null check (step between 1 and 16), reason text not null check (length(btrim(reason)) between 3 and 120), until date not null,
  set_by text not null check (set_by in ('team','daisy','text')), created_at timestamptz not null default now(), ended_at timestamptz, how text check (how in ('date','moved','team','new')));
create unique index home_holds_one on private.home_holds (lead_id) where ended_at is null;
-- Texts already read for a reason and a date.
create table private.home_reads (comm_id uuid primary key references public.lead_communications(id) on delete cascade, lead_id uuid not null, at timestamptz not null default now(), held boolean);
alter table private.home_holds enable row level security; alter table private.home_reads enable row level security;
revoke all on private.home_holds, private.home_reads from public, anon, authenticated;

create function private.on_hold(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $$ select exists (select 1 from private.home_holds h where h.lead_id = p_lead and h.ended_at is null) $$;
-- The last time this person did anything: opened a page, added a paper, wrote or called us, talked with Daisy, booked, or came off a hold.
create function private.home_moved(p_lead uuid) returns timestamptz language sql stable security definer set search_path to '' as $$
  select greatest(private.prephub_quiet_since(p_lead, null), (select max(d.saved_at) from public.prephub_documents d where d.lead_id = p_lead),
    (select max(c.created_at) from private.welcome_calls c where c.lead_id = p_lead and c.status = 'done' and coalesce(c.result->>'outcome','talked') not in ('voicemail','wrong_person')),
    (select case when b.slot <= now() then greatest(b.booked_at, b.slot) else b.booked_at end from private.doug_live_bookings b where b.lead_id = p_lead),
    (select max(a.occurred_at) from public.prephub_application_audit a where a.lead_id = p_lead), (select h.opened_at from private.home_files h where h.lead_id = p_lead),
    -- A text we have not answered is on us, so they get one more day.
    (select t.pending_since + interval '24 hours' from private.prephub_sms_threads t where t.lead_id = p_lead and t.pending_since is not null),
    (select max(h.ended_at) from private.home_holds h where h.lead_id = p_lead)) $$;
-- May Daisy call them at all, whatever the hour.
create function private.home_can_call(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.prephub_leads l cross join lateral (select p.agreed, p.how, p.phone from public.dpa_permissions p where p.lead_id = l.id and p.channel = 'ai_call' order by p.agreed_at desc limit 1) k
    where l.id = p_lead and k.agreed and k.how in ('checkbox','button') and k.phone = right(regexp_replace(l.phone,'\D','','g'),10) and not public.ws_sms_stopped(l.phone)
      and not exists (select 1 from public.prephub_phone_suppressions s where s.phone = private.prephub_e164(l.phone)) and not coalesce((public.daisy_phone_contact_state(private.prephub_e164(l.phone))->>'blocked')::boolean,true)) $$;

-- People at 100% whose application isn't in yet: step 1 until they open it, then step 2.
create function private.home_early() returns table (lead_id uuid, step integer, since timestamptz) language sql stable security definer set search_path to '' as $$
  select l.id, case when o.at is null then 1 else 2 end, coalesce(o.at, l.dpa_entered_at) from public.prephub_leads l join public.lead_operations p on p.lead_id = l.id
    cross join lateral (select min(e.at) at from (select r.clicked_at at from private.prephub_application_referrals r where r.lead_id = l.id union all select s.created_at from public.prephub_application_starts s where s.lead_id = l.id union all select a.started_at from public.prephub_application_access a where a.lead_id = l.id) e where e.at >= l.dpa_entered_at) o
  where l.nurture_track = 'dpa' and l.current_readiness_score >= 100 and l.dpa_entered_at > now() - interval '90 days' and p.archived_at is null and p.deleted_at is null and p.purging_at is null and not coalesce(p.preapproval_received,false)
    and not exists (select 1 from public.prephub_applications a where a.lead_id = l.id and a.submitted_at is not null) and not exists (select 1 from private.home_files h where h.lead_id = l.id)
    and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id) $$;
-- Where each file stands, by the numbers on the map.
create function private.home_steps() returns table (lead_id uuid, step integer, since timestamptz) language sql stable security definer set search_path to '' as $$
  select s.lead_id, n.step, coalesce(case n.step when 8 then h.offer_at when 7 then s.contacted else (select m.at from private.home_marks m where m.lead_id = s.lead_id and m.step = case n.step when 16 then 'closed' when 15 then 'clear' when 14 then 'good' when 13 then 'insp_in' when 10 then 'deposit' when 9 then 'contract' when 6 then 'approved' when 5 then 'sent' when 4 then 'talked' when 3 then 'submitted' end) end, s.submitted, s.approved, now())
  from private.home_state() s left join private.home_files h on h.lead_id = s.lead_id cross join lateral (select case when s.closed is not null then 16 when s.clear is not null then 15 when s.contract is not null and s.good is not null then 14 when s.contract is not null and s.insp_in is not null then 13 when s.contract is not null and s.deposit is not null then 10 when s.contract is not null then 9
    when s.not_yet is not null then 0 when s.approved is not null and h.offer_at is not null then 8 when s.approved is not null and s.contacted is not null then 7 when s.approved is not null then 6 when s.sent is not null then 5 when s.talked is not null then 4 else 3 end step) n
  union all select * from private.home_early() $$;

-- What is open right now for each file. After the contract, several things run at once, and each one keeps its own place.
create function private.home_lane() returns table (lead_id uuid, step integer, base timestamptz, deal text, data jsonb) language sql stable security definer set search_path to '' as $$
  with a as (select s.*, h.offer_at, h.title_wait_at, coalesce(m.k,'{}') k, coalesce(to_char((m.k->>'contract')::timestamptz,'YYMMDDHH24MI'),'') deal, coalesce(o.transaction_workflow->>'closingDisclosureReceived','') = 'Signed' signed,
      s.not_yet is null and m.k->>'sent' is null and m.k->>'approved' is null and m.k->>'contract' is null early, m.k->>'approved' is not null and m.k->>'contract' is null and s.not_yet is null looking, m.k->>'contract' is not null and m.k->>'closed' is null buying
    from private.home_state() s join public.lead_operations o on o.lead_id = s.lead_id left join private.home_files h on h.lead_id = s.lead_id left join lateral (select jsonb_object_agg(z.step, z.at) k from private.home_marks z where z.lead_id = s.lead_id) m on true)
  select lead_id, 3, (k->>'submitted')::timestamptz, '', '{}'::jsonb from a where early and k->>'talked' is null and booked is null and k->>'submitted' is not null
  union all select lead_id, 4, (k->>'talked')::timestamptz, '', '{}' from a where early and k->>'talked' is not null and k->>'papers' is null
  union all select lead_id, 5, (k->>'sent')::timestamptz, '', '{}' from a where k->>'sent' is not null and k->>'approved' is null and k->>'contract' is null and not_yet is null
  union all select lead_id, 6, (k->>'approved')::timestamptz, '', '{}' from a where looking and offer_at is null and contacted is null and coalesce(meeting < now(), true)
  union all select lead_id, 7, greatest(contacted, showing, meeting), '', '{}' from a where looking and offer_at is null and contacted is not null and coalesce(showing < now(), true) and coalesce(meeting < now(), true)
  union all select lead_id, 8, offer_at, '', '{}' from a where looking and offer_at is not null
  union all select lead_id, 9, (k->>'contract')::timestamptz, deal, jsonb_build_object('due',deposit_due) from a where buying and k->>'deposit' is null
  union all select lead_id, 10, (k->>'contract')::timestamptz, deal, jsonb_build_object('insp',insp_booked,'ins',insured,'due',insp_due) from a where buying and k->>'insp_in' is null and not insp_booked
  union all select lead_id, 11, title_wait_at, deal, '{}' from a where buying and title_wait_at is not null
  union all select lead_id, 12, (k->>'contract')::timestamptz, deal, jsonb_build_object('insp',insp_booked or k->>'insp_in' is not null,'ins',insured,'due',insp_due) from a where buying and not insured
  union all select lead_id, 13, (k->>'ordered')::timestamptz, deal, '{}' from a where buying and k->>'ordered' is not null and k->>'good' is null and not low
  union all select a.lead_id, 14, coalesce((select z.created_at from private.home_sends z where z.lead_id = a.lead_id and z.touch = 'need:'||left(md5(needs),10) limit 1), now()), left(md5(needs),10), jsonb_build_object('needs',needs) from a where buying and needs is not null and k->>'clear' is null
  union all select a.lead_id, 15, coalesce((select z.created_at from private.home_sends z where z.lead_id = a.lead_id and z.touch = 'disclosure:'||a.deal limit 1), now()), deal, jsonb_build_object('at',closing,'day',closing_day) from a where buying and disclosure and not signed $$;
-- The follow-ups, in order, by hours without movement. The words live in manager/home-track.mjs.
create function private.home_ladder() returns table (step integer, n integer, touch text, who text, channel text, hrs integer) language sql immutable set search_path to '' as $$ values
  (3,1,'book2','client','sms',24),(3,2,'book3','client','call',48),(3,3,'book5','client','email',96),
  (4,1,'papers2','client','sms',24),(4,2,'papers4','client','call',48),(4,3,'papers6','client','sms',96),
  (5,1,'stucklender','owner','sms',48),
  (6,1,'meet2','client','sms',24),(6,2,'meet3','client','call',48),(6,3,'meet4','client','sms',96),
  (7,1,'quiet:1','client','sms',48),(7,2,'homecall','client','call',96),(7,3,'quiet:2','client','sms',264),(7,4,'quiet:3','client','sms',432),
  (8,1,'stuckcontract','owner','sms',48),
  (9,1,'deposit2','client','sms',24),
  (10,1,'inspect','client','sms',24),(10,2,'inspectcall','client','call',48),
  (11,1,'title2','client','sms',24),(11,2,'stucktitle','owner','sms',48),
  (12,1,'inspect','client','sms',24),(12,2,'insure2','client','sms',48),(12,3,'insurecall','client','call',96),
  (13,1,'stuckappraisal','owner','sms',120),
  (14,1,'needcall','client','call',24),(14,2,'stuckneed','owner','sms',48),
  (15,1,'sign2','client','sms',24),(15,2,'stucksign','owner','sms',30),
  -- Then once a month, until there is an offer.
  (3,11,'checkin:3-1','client','sms',816),(3,12,'checkin:3-2','client','sms',1536),(3,13,'checkin:3-3','client','sms',2256),(4,11,'checkin:4-1','client','sms',816),(4,12,'checkin:4-2','client','sms',1536),(4,13,'checkin:4-3','client','sms',2256),
  (6,11,'checkin:6-1','client','sms',816),(6,12,'checkin:6-2','client','sms',1536),(6,13,'checkin:6-3','client','sms',2256),(7,11,'checkin:7-1','client','sms',1152),(7,12,'checkin:7-2','client','sms',1872),(7,13,'checkin:7-3','client','sms',2592) $$;
create function private.home_due() returns table (lead_id uuid, touch text, who text, channel text, data jsonb, due timestamptz) language sql stable security definer set search_path to '' as $$
  with st as (select on_since from private.home_settings where id),
  l as (select q.*, private.home_moved(q.lead_id) moved from private.home_lane() q cross join st where q.base >= st.on_since and not private.on_hold(q.lead_id)),
  -- A call they never agreed to is not on their ladder.
  r as (select l.*, g.n, case when l.deal = '' then g.touch else g.touch||':'||l.deal end touch, g.who, g.channel, g.hrs, min(g.hrs) over (partition by l.lead_id, l.step) first_hrs
    from l join private.home_ladder() g on g.step = l.step where g.channel <> 'call' or private.home_can_call(l.lead_id)),
  d as (select r.*, z.at sent from r left join lateral (select max(h.created_at) at from private.home_sends h where h.lead_id = r.lead_id and h.touch = r.touch and h.who = r.who) z on true),
  w as (select d.*, max(d.sent) over (partition by d.lead_id, d.step) last_at, max(d.hrs) filter (where d.sent is not null) over (partition by d.lead_id, d.step) last_hrs from d),
  q as (select distinct on (w.lead_id, w.step) w.*, greatest(w.base + make_interval(hours => w.first_hrs), w.moved + make_interval(hours => w.first_hrs), w.last_at + make_interval(hours => w.hrs - w.last_hrs)) due from w where w.sent is null and w.hrs > coalesce(w.last_hrs, 0) order by w.lead_id, w.step, w.n)
  -- After the contract several steps run at once. Still only one follow-up text or email a day, the earliest step first.
  select distinct on (q.lead_id, q.who, q.channel = 'call', case when q.who = 'owner' then q.touch end) q.lead_id, q.touch, q.who, q.channel, q.data, q.due from q
    where q.due <= now() and (q.who = 'owner' or q.channel = 'call' or not exists (select 1 from private.home_sends t join private.home_ladder() g on split_part(g.touch,':',1) = split_part(t.touch,':',1) where t.lead_id = q.lead_id and t.who = 'client' and t.channel <> 'call' and timezone('America/New_York',t.created_at)::date = timezone('America/New_York',now())::date))
    order by q.lead_id, q.who, q.channel = 'call', case when q.who = 'owner' then q.touch end, q.step, q.n $$;

-- Someone who isn't in PREPHUB's application list yet still gets their name, number and permissions.
create function private.home_brief_early(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('lead',l.id,'first',l.first_name,'last',l.last_name,'phone',right(regexp_replace(l.phone,'\D','','g'),10),'email',l.email,'texts',private.prephub_sms_can_send(l.id, private.prephub_e164(l.phone)),'emails',public.prephub_audit_consent_email_allowed(l.id),'in_house',true,'owner',st.owner_phone,'early',true)
  from public.prephub_leads l cross join private.home_settings st where l.id = p_lead $$;
-- Holds: the ones they moved past end quietly. The rest are checked on the day they set, about the exact thing they were waiting on.
create function private.home_checks_back() returns void language plpgsql security definer set search_path to '' as $$
declare today date := timezone('America/New_York',now())::date; st private.home_settings; r record; b jsonb;
begin
  select * into st from private.home_settings where id;
  for r in select h.*, s.step now_step from private.home_holds h left join private.home_steps() s on s.lead_id = h.lead_id where h.ended_at is null loop
    if r.now_step is null or r.now_step > r.step and not (r.step in (9,10,11,12) and r.now_step < 15) then update private.home_holds set ended_at = now(), how = 'moved' where id = r.id;
    elsif r.until <= today then
      b := coalesce(private.home_brief(r.lead_id), private.home_brief_early(r.lead_id));
      insert into private.home_sends (lead_id, touch, who, channel, data) select r.lead_id, 'back:'||r.id, x.who, x.ch, jsonb_build_object('step',r.step,'reason',r.reason)
        from (select case when r.step in (5,8,11,13,15) then 'owner' else 'client' end who, case when r.step in (5,8,11,13,15) or (b->>'texts')::boolean then 'sms' when (b->>'emails')::boolean then 'email' end ch) x where x.ch is not null on conflict do nothing;
      update private.home_holds set ended_at = now(), how = 'date' where id = r.id;
    end if;
  end loop;
  -- Steps 1 and 2, after the first 3 days: they moved, then went 48 hours without finishing. One text for each quiet spell.
  insert into private.home_sends (lead_id, touch, who, channel, data)
    select q.lead_id, 'again:'||to_char(q.moved,'YYMMDD'), 'client', case when q.sms_allowed then 'sms' else 'email' end, jsonb_build_object('step',q.step)
    from (select e.lead_id, e.step, j.sms_allowed, j.email_allowed, private.home_moved(e.lead_id) moved from private.home_early() e join private.prephub_dpa_journey_state j on j.lead_id = e.lead_id join public.prephub_leads l on l.id = e.lead_id
      where private.home_day(j.ready_at) > 3 and j.submitted_at is null and coalesce(j.call_at < now(), true) and not coalesce(private.savings_hold(l.assessment),false) and not coalesce(private.under_income(l),false)) q
    where q.moved >= st.lanes_since and q.moved between now() - interval '5 days' and now() - interval '48 hours' and (q.sms_allowed or q.email_allowed)
      and not exists (select 1 from public.lead_communications m where m.lead_id = q.lead_id and m.direction = 'outbound' and m.channel in ('sms','email') and m.occurred_at > now() - interval '40 hours') on conflict do nothing;
end $$;
create function private.home_put_on_hold(p_lead uuid, p_reason text, p_until date, p_by text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s integer; today date := timezone('America/New_York',now())::date;
begin
  select h.step into s from private.home_steps() h where h.lead_id = p_lead; if s is null then return '{"error":"This client isn''t on the lead-to-closing steps."}'; end if;
  if length(btrim(coalesce(p_reason,''))) not between 3 and 120 then return '{"error":"Add the reason."}'; end if;
  if p_until is null or p_until <= today or p_until > today + 180 then return '{"error":"Pick a date to check back, from tomorrow to 6 months out."}'; end if;
  update private.home_holds set ended_at = now(), how = 'new' where lead_id = p_lead and ended_at is null;
  insert into private.home_holds (lead_id, step, reason, until, set_by) values (p_lead, greatest(s,3 * (s = 0)::integer, 1), btrim(p_reason), p_until, p_by);
  delete from private.home_sends where lead_id = p_lead and status = 'claimed' and who = 'client' and split_part(touch,':',1) in (select split_part(g.touch,':',1) from private.home_ladder() g);
  update private.welcome_calls set callback_done = true where lead_id = p_lead and not callback_done and callback_at > now(); -- the date replaces an older call back
  return jsonb_build_object('saved',true,'spoken',to_char(p_until,'FMDay, FMMonth FMDD'),'step',s);
end $$;
-- From a call. Practice calls save nothing.
create function public.home_hold_call(p_id uuid, p_reason text, p_until text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c private.welcome_calls; d date := private.home_date(p_until); o jsonb;
begin
  select * into c from private.welcome_calls where id = p_id; if c.id is null then return '{"saved":false}'; end if;
  if c.lead_id is null then if d is null or d <= current_date then return '{"saved":false,"next":"Ask what day to check back."}'; end if; return jsonb_build_object('saved',true,'spoken',to_char(d,'FMDay, FMMonth FMDD')); end if;
  o := private.home_put_on_hold(c.lead_id, p_reason, d, 'daisy'); if o ? 'error' then return jsonb_build_object('saved',false,'next',o->>'error'); end if;
  update private.welcome_calls set result = coalesce(result,'{}') || jsonb_build_object('hold',left(p_reason,120),'hold_until',d) where id = p_id; return o;
end $$;
-- From a text. The words are read once; only a clear reason and a clear date set a hold.
create function private.home_unread() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(q.id),'[]') from (select m.id from public.lead_communications m join private.home_steps() s on s.lead_id = m.lead_id where m.direction = 'inbound' and m.channel in ('sms','email') and length(btrim(coalesce(m.summary,''))) > 5 and s.step between 1 and 15
    and m.occurred_at > greatest(now() - interval '2 hours', (select lanes_since from private.home_settings where id)) and m.occurred_at < now() - interval '40 seconds' and not exists (select 1 from private.home_reads r where r.comm_id = m.id) order by m.occurred_at limit 4) q $$;
create function public.home_read(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare m public.lead_communications; s integer;
begin
  select * into m from public.lead_communications where id = p_id and direction = 'inbound'; if m.id is null then return null; end if;
  insert into private.home_reads (comm_id, lead_id) values (m.id, m.lead_id) on conflict do nothing; if not found then return null; end if;
  select h.step into s from private.home_steps() h where h.lead_id = m.lead_id;
  return jsonb_build_object('text',m.summary,'step',s,'today',to_char(timezone('America/New_York',now()),'FMDay YYYY-MM-DD'),'asked',(select left(o.summary,300) from public.lead_communications o where o.lead_id = m.lead_id and o.direction = 'outbound' and o.channel = 'sms' and o.occurred_at < m.occurred_at order by o.occurred_at desc limit 1));
end $$;
create function public.home_read_hold(p_id uuid, p_reason text, p_until text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v uuid; o jsonb;
begin
  select lead_id into v from private.home_reads where comm_id = p_id and held is null; if v is null then return null; end if;
  o := private.home_put_on_hold(v, p_reason, private.home_date(p_until), 'text'); update private.home_reads set held = not o ? 'error' where comm_id = p_id; if o ? 'error' then return o; end if;
  insert into private.home_sends (lead_id, touch, who, channel, data) select v, 'held:'||p_id, x.w, case when x.w = 'owner' or (select private.prephub_sms_can_send(l.id, private.prephub_e164(l.phone)) from public.prephub_leads l where l.id = v) then 'sms' else 'email' end, jsonb_build_object('reason',p_reason,'day',private.home_date(p_until),'step',(o->>'step')::integer) from (values ('client'),('owner')) x(w) on conflict do nothing;
  return o || jsonb_build_object('ids',(select jsonb_agg(id) from private.home_sends where touch = 'held:'||p_id and status = 'claimed'));
end $$;

create or replace function public.home_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare st private.home_settings; et time := timezone('America/New_York',now())::time; today date := timezone('America/New_York',now())::date; morn boolean; eve boolean; mail boolean; day_ boolean; out jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('home_track')); select * into st from private.home_settings where id; perform private.home_sync(); if not st.sending or st.on_since is null then return '[]'; end if;
  morn := et between '11:00' and '16:59'; eve := et between '18:00' and '19:44'; mail := et between '10:00' and '16:59'; day_ := et between '08:00' and '20:30';
  insert into private.home_sends (lead_id, touch, who, channel, data)
  select q.lead_id, q.touch, q.who, case when q.who = 'client' and q.channel = 'sms' and not q.texts then 'email' else q.channel end, q.data from (
    with s as (select x.*, coalesce(m.k,'{}') k, coalesce(to_char((m.k->>'contract')::timestamptz,'YYMMDDHH24MI'),'') deal from private.home_state() x left join lateral (select jsonb_object_agg(z.step, z.at) k from private.home_marks z where z.lead_id = x.lead_id) m on true),
    a as (select s.*, (k->>'submitted')::timestamptz >= st.on_since as fresh, not_yet is null and k->>'sent' is null and k->>'approved' is null and k->>'contract' is null as early, k->>'approved' is not null and k->>'contract' is null and not_yet is null as looking, k->>'contract' is not null and k->>'closed' is null as buying,
      private.home_day((k->>'submitted')::timestamptz) d2, private.home_day((k->>'talked')::timestamptz) d3, private.home_day((k->>'approved')::timestamptz) d5, private.home_day((k->>'contract')::timestamptz) d6, extract(epoch from now() - (k->>'approved')::timestamptz) / 3600 hrs,
      exists (select 1 from private.welcome_calls c where c.lead_id = s.lead_id and (c.status = 'dialing' or c.created_at > now() - interval '12 hours' or not c.callback_done and c.callback_at > now() - interval '2 hours')) called from s)
    -- Follow-ups for anyone not moving, one at a time, from where they stopped. The rest below is news and dates, and always goes.
    select d.lead_id, d.touch, d.who, d.channel, a.texts, d.data, d.channel <> 'call' or not a.called ok from private.home_due() d join a on a.lead_id = d.lead_id where case when d.who = 'owner' then et between '09:00' and '19:00' when d.channel = 'call' then eve when d.channel = 'email' then mail else morn end
    union all select lead_id, 'papers1', 'client', 'sms', texts, '{}', true from a where early and k->>'papers' is null and (k->>'talked')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'papersin', 'client', 'sms', texts, '{}', true from a where early and k->>'talked' is not null and (k->>'papers')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    -- 5. The realtor. The letter itself goes out when Send congratulations is pushed.
    union all select lead_id, 'called1', 'realtor', 'sms', texts, '{}', true from a where looking and approved > st.on_since and contacted is null and hrs >= 1 and d5 <= 2 and et between '09:00' and '19:00'
    union all select lead_id, 'calledeod', 'owner', 'sms', texts, '{}', true from a where looking and approved > st.on_since and contacted is null and hrs >= 2 and d5 <= 3 and et between '18:00' and '20:00'
    union all select lead_id, 'meetday:'||today, 'client', 'sms', texts, jsonb_build_object('at',meeting), true from a where looking and timezone('America/New_York',meeting)::date = today and meeting > now() + interval '1 hour' and et between '08:30' and '11:30'
    union all select lead_id, 'homes:'||today, 'client', 'sms', texts, '{}', true from a where looking and timezone('America/New_York',showing)::date = today and showing < now() - interval '1 hour' and et between '18:00' and '20:00'
    union all select lead_id, 'expires:'||good_until, 'owner', 'sms', texts, jsonb_build_object('day',good_until), true from a where looking and good_until - 30 <= today and good_until >= today and morn
    -- 6 and 7. The contract and the deposit.
    union all select lead_id, 'contract:'||deal, 'client', 'sms', texts, '{}', not signed_here from a where buying and (k->>'contract')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'contractcall:'||deal, 'client', 'call', texts, jsonb_build_object('due',deposit_due), not called from a where buying and k->>'deposit' is null and (k->>'contract')::timestamptz between greatest(st.on_since, now() - interval '30 hours') and now() - interval '45 minutes' and et between '09:00' and '19:44'
    union all select lead_id, 'deposit:'||deal, 'client', 'sms', texts, jsonb_build_object('due',deposit_due), true from a where buying and k->>'deposit' is null and (k->>'contract')::timestamptz between greatest(st.on_since, now() - interval '30 hours') and now() - interval '30 minutes' and day_
    union all select lead_id, 'depositcall:'||deal, 'client', 'call', texts, jsonb_build_object('due',deposit_due), not called from a where buying and k->>'deposit' is null and deposit_due - 1 = today and eve
    union all select lead_id, 'depositin:'||deal, 'client', 'sms', texts, '{}', true from a where buying and (k->>'deposit')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    -- 8. Inspection and insurance.
    union all select lead_id, 'report:'||deal, 'client', 'sms', texts, jsonb_build_object('due',insp_due), true from a where buying and (k->>'insp_in')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'decide:'||deal, w.who, 'sms', texts, jsonb_build_object('due',insp_due), true from a cross join (values ('owner'),('realtor')) w(who) where buying and not decided and k->>'ordered' is null and insp_due between today and today + 2 and mail and (w.who = 'owner' or realtor_phone ~ '^\d{10}$' and realtor_phone <> st.owner_phone)
    -- 9 and 10. The appraisal and final underwriting.
    union all select lead_id, 'ordered:'||deal, 'client', 'sms', texts, '{}', true from a where buying and k->>'good' is null and not low and (k->>'ordered')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'good:'||deal, 'client', 'sms', texts, '{}', true from a where buying and (k->>'good')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'need:'||left(md5(needs),10), 'client', 'sms', texts, jsonb_build_object('needs',needs), true from a where needs is not null and k->>'clear' is null and buying and day_
    union all select a.lead_id, 'review:'||deal||':'||floor(extract(epoch from now() - (k->>'good')::timestamptz)/432000), 'client', 'sms', texts, '{}', not exists (select 1 from private.home_sends z where z.lead_id = a.lead_id and z.who = 'client' and z.sent_at > now() - interval '4 days') from a where buying and needs is null and k->>'clear' is null and extract(epoch from now() - (k->>'good')::timestamptz)/432000 between 1 and 4 and (k->>'good')::timestamptz > st.on_since and morn
    union all select a.lead_id, 'title:'||deal, 'client', 'sms', texts, '{}', true from a join private.home_files h on h.lead_id = a.lead_id where buying and h.title_at > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'insured:'||deal, 'client', 'sms', texts, '{}', true from a where buying and (k->>'insured')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    -- 11 and 12. Clear to close, and the keys.
    union all select lead_id, 'clear:'||deal, 'client', 'sms', texts, jsonb_build_object('at',closing,'day',closing_day), true from a where buying and (k->>'clear')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'disclosure:'||deal, 'client', 'email', texts, jsonb_build_object('at',closing,'day',closing_day), true from a where buying and disclosure and coalesce(closing_day >= today, true) and day_
    union all select lead_id, 'wire:'||deal, 'client', 'sms', texts, jsonb_build_object('at',closing,'day',closing_day), true from a where buying and k->>'clear' is not null and closing_day - today between 1 and 2 and morn
    union all select lead_id, 'lastcall:'||deal, 'client', 'call', texts, jsonb_build_object('at',closing,'day',closing_day), not called from a where buying and k->>'clear' is not null and closing_day - 1 = today and eve
    union all select lead_id, 'closed', 'client', 'sms', texts, '{}', true from a where (k->>'closed')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'week1', 'client', 'email', texts, '{}', true from a where (k->>'closed')::timestamptz > st.on_since and timezone('America/New_York',(k->>'closed')::timestamptz)::date + 7 = today and mail
    union all select lead_id, 'month1', 'client', 'sms', texts, '{}', true from a where (k->>'closed')::timestamptz > st.on_since and timezone('America/New_York',(k->>'closed')::timestamptz)::date + 30 = today and morn
    union all select lead_id, 'homestead', 'client', 'email', texts, '{}', true from a where (k->>'closed')::timestamptz > st.on_since and extract(year from (k->>'closed')::timestamptz) = extract(year from today) - 1 and to_char(today,'MMDD') between '0105' and '0131' and mail
  ) q join private.home_state() e on e.lead_id = q.lead_id where q.ok and (q.who <> 'client' or q.channel = 'call' and private.event_call_ok(q.lead_id,'out') or q.channel <> 'call' and (e.texts and q.channel = 'sms' or e.emails))
  on conflict do nothing;
  if morn then perform private.home_checks_back(); end if;
  select coalesce(jsonb_agg(id),'[]') into out from (select v.id from private.home_sends v where v.status = 'claimed' and v.due_at <= now() and v.due_at > now() - interval '20 hours'
    -- One call per person in half a day. The dated one goes first, and the other waits for the morning.
    and (v.channel <> 'call' or et between '09:00' and '19:45' and private.event_call_ok(v.lead_id,'out') and not exists (select 1 from private.home_sends o where o.lead_id = v.lead_id and o.channel = 'call' and (o.sent_at > now() - interval '12 hours'
      or o.status = 'claimed' and o.id <> v.id and o.due_at <= now() and o.due_at > now() - interval '20 hours' and (o.touch !~ '^(deposit|last)call', o.due_at, o.id) < (v.touch !~ '^(deposit|last)call', v.due_at, v.id)))) order by v.due_at limit 6) z;
  return out;
end $$;
create or replace function private.home_tick() returns void language plpgsql security definer set search_path to '' as $$
declare ids jsonb := public.home_claim(); unread jsonb := case when (select sending from private.home_settings where id) then private.home_unread() else '[]' end;
begin
  if jsonb_array_length(ids) > 0 then perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/home-track', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','send','ids',ids), timeout_milliseconds := 60000); end if;
  if jsonb_array_length(unread) > 0 then perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/home-track', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','read','ids',unread), timeout_milliseconds := 60000); end if;
end $$;

-- The Manager: every client on the road, the step they are on, and whether they are engaged, not engaged or on hold.
create or replace function public.manager_home_track() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(q.j order by q.since) from (
    select p.since, jsonb_build_object('id',p.lead_id,'step',p.step,'since',p.since,'days',timezone('America/New_York',now())::date - timezone('America/New_York',p.since)::date + 1,'moved',v.moved,
      'lane',case when hd.id is not null then 'hold' when p.step in (0,16) then 'engaged' when p.step <= 2 then case when greatest(p.since,v.moved) < now() - interval '24 hours' then 'quiet' else 'engaged' end when ln.late then 'quiet' else 'engaged' end,
      'week',hd.id is null and p.step between 1 and 15 and greatest(p.since,v.moved) < now() - interval '7 days' and (p.step <= 2 or coalesce(ln.late,false)),
      'hold',case when hd.id is not null then jsonb_build_object('reason',hd.reason,'until',hd.until,'by',hd.set_by,'step',hd.step) end,
      'booked',z.booked,'talked',z.talked,'papers',(select jsonb_agg(jsonb_build_object('label',i->>'label','done',(i->>'done')::boolean)) from jsonb_array_elements(case when p.step > 2 then private.prephub_file(p.lead_id)->'items' else '[]' end) i where i->>'step' = '5' and i->>'k' <> 'rep'),
      'letter',h.letter_name,'good_until',h.good_until,'approved',z.approved,'pushed',h.approved_at,'not_yet',z.not_yet_area,'contacted',z.contacted,'meeting',z.meeting,'realtor',z.realtor,'offer',h.offer_at,'deposit',z.deposit is not null,'deposit_due',z.deposit_due,'insp_booked',coalesce(z.insp_booked,false),'title',h.title_at is not null,'title_wait',h.title_wait_at is not null,'insured',coalesce(z.insured,false),'insp_in',z.insp_in is not null,'insp_due',z.insp_due,'decided',z.decided,'ordered',z.ordered is not null,'good',z.good is not null,'low',z.low,'needs',z.needs,'clear',z.clear is not null,'disclosure',z.disclosure,'signed',coalesce(o.transaction_workflow->>'closingDisclosureReceived','') = 'Signed','closing',z.closing,
      'sent',(select jsonb_agg(jsonb_build_object('t',split_part(e.touch,':',1),'who',e.who,'ch',e.channel,'st',e.status,'at',coalesce(e.sent_at,e.created_at),'w',e.words) order by e.created_at desc) from (select * from private.home_sends e where e.lead_id = p.lead_id order by e.created_at desc limit 12) e)) j
    from private.home_steps() p join public.lead_operations o on o.lead_id = p.lead_id left join private.home_state() z on z.lead_id = p.lead_id left join private.home_files h on h.lead_id = p.lead_id left join private.home_holds hd on hd.lead_id = p.lead_id and hd.ended_at is null
      cross join lateral (select private.home_moved(p.lead_id) moved) v
      left join lateral (select bool_or(greatest(l.base,v.moved) + make_interval(hours => (select min(g.hrs) from private.home_ladder() g where g.step = l.step)) < now()) late from private.home_lane() l where l.lead_id = p.lead_id) ln on true
    where z.closed is null or z.closed > now() - interval '60 days') q), '[]');
end $$;
create function public.manager_home_hold(p_lead uuid, p_reason text, p_until date) returns jsonb language plpgsql security definer set search_path to '' as $$
declare o jsonb;
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  if p_reason is null then update private.home_holds set ended_at = now(), how = 'team' where lead_id = p_lead and ended_at is null; return '{"ok":true}'; end if;
  o := private.home_put_on_hold(p_lead, p_reason, p_until, 'team'); if o ? 'error' then raise exception '%', o->>'error'; end if; return o;
end $$;
do $do$
declare r record; d text;
begin
  for r in select * from (values
    ('public.manager_home_mark(uuid,text,text,jsonb)', $$  elsif p_key = 'contract' then$$, $$  elsif p_key = 'offer' then update private.home_files set offer_at = case when undo then null else now() end, updated_at = now() where lead_id = p_lead;
  elsif p_key = 'title' then update private.home_files set title_at = case when undo then null else now() end, title_wait_at = null, updated_at = now() where lead_id = p_lead;
  elsif p_key = 'title_wait' then update private.home_files set title_wait_at = case when undo then null else now() end, updated_at = now() where lead_id = p_lead;
  elsif p_key = 'signed' then w := jsonb_build_object('closingDisclosureReceived',case when undo then 'Sent' else 'Signed' end);
  elsif p_key = 'contract' then
    if undo then update private.home_files set offer_at = null, title_at = null, title_wait_at = null where lead_id = p_lead; end if;$$),
    ('private.home_sync()', $$('insp_in',s.insp_in)$$, $$('insp_in',s.insp_in),('insured',case when s.insured then now() end)$$),
    ('public.home_job(uuid)', $$b := private.home_brief(j.lead_id);
  if b is null$$, $$b := coalesce(private.home_brief(j.lead_id), private.home_brief_early(j.lead_id));
  -- Only news, dates and the check back go out while someone is on hold.
  if j.who = 'client' and private.on_hold(j.lead_id) and split_part(j.touch,':',1) <> 'held' and (split_part(j.touch,':',1) = 'again' or split_part(j.touch,':',1) in (select split_part(g.touch,':',1) from private.home_ladder() g)) then b := null; end if;
  if b is null$$),
    ('public.home_job(uuid)', $$  insert into private.home_files (lead_id) values (j.lead_id) on conflict do nothing;$$, $$  if b ? 'early' then return b || jsonb_build_object('id',j.id,'touch',split_part(j.touch,':',1),'who',j.who,'channel',j.channel,'data',j.data); end if;
  insert into private.home_files (lead_id) values (j.lead_id) on conflict do nothing;$$)
  ) v(f, was, now_is) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not found once in %: %', r.f, r.was; end if;
    execute replace(d, r.was, r.now_is);
  end loop;
end $do$;
-- Opening their home page counts as movement.
create or replace function public.home_open(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare h private.home_files;
begin
  if p_token !~ '^[A-Za-z0-9]{12}$' then return null; end if;
  update private.home_files set opened_at = now() where client_token = p_token and client_until > now() returning * into h; if h.lead_id is null then return null; end if;
  return jsonb_build_object('lead',h.lead_id,'client',(select jsonb_build_object('id',c.id,'turn',coalesce(c.deal->>'turn','0')) from public.ft_clients c where c.lead_id = h.lead_id and not c.sample order by c.created_at desc limit 1));
end $$;
-- Steps 1 and 2 keep the messages they have. A hold pauses them, coming off one restarts the count, and an email back no longer silences someone for 30 days.
do $do$
declare d text := pg_get_viewdef('private.prephub_dpa_journey_state'::regclass); r record;
begin
  for r in select * from (values ('GREATEST(l.dpa_entered_at, call.slot, talk.at, answer.at)', 'GREATEST(l.dpa_entered_at, call.slot, talk.at, answer.at, (SELECT max(hh.ended_at) FROM private.home_holds hh WHERE hh.lead_id = l.id))'),
    ('WHERE (release_state.singleton AND', 'WHERE ((app.submitted_at IS NOT NULL OR NOT private.on_hold(l.id)) AND release_state.singleton AND'), ('''30 days''::interval', '''2 days''::interval')) v(was, now_is) loop
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'The journey view changed: %', r.was; end if; d := replace(d, r.was, r.now_is);
  end loop;
  execute 'create or replace view private.prephub_dpa_journey_state as ' || d;
end $do$;

revoke all on function private.on_hold(uuid), private.home_moved(uuid), private.home_can_call(uuid), private.home_early(), private.home_steps(), private.home_lane(), private.home_ladder(), private.home_due(), private.home_brief_early(uuid), private.home_checks_back(), private.home_put_on_hold(uuid,text,date,text), private.home_unread(), public.home_hold_call(uuid,text,text), public.home_read(uuid), public.home_read_hold(uuid,text,text), public.manager_home_hold(uuid,text,date) from public, anon, authenticated;
grant execute on function public.home_hold_call(uuid,text,text), public.home_read(uuid), public.home_read_hold(uuid,text,text) to service_role;
grant execute on function public.manager_home_hold(uuid,text,date) to authenticated;
