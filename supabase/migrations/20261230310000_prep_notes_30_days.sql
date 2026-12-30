-- Doug, Dec 30 2026: nobody is booked with him unless the money is in hand or 30 days out at most. Later than that, Daisy sets a
-- check-in on her own calendar, and on that call they confirm they have it before she books him. She keeps notes on every client and reads them first.

-- One row per conversation. Written as the call goes, so a dropped call still leaves its notes.
create table private.prep_notes (call_id uuid primary key references private.welcome_calls(id) on delete cascade, lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  at timestamptz not null default now(), note text, answers jsonb not null default '{}', follow_at timestamptz, outcome text, updated_at timestamptz not null default now());
create index prep_notes_lead on private.prep_notes (lead_id, at desc);
alter table private.prep_notes enable row level security; revoke all on private.prep_notes from public, anon, authenticated;
alter table private.prep_dates add column tries integer not null default 0;

create function private.prep_day(p text) returns date language plpgsql immutable set search_path to '' as $$
begin if p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if; return p::date; exception when others then return null; end $$;
-- What they said, in plain words. Used on the client's record.
create function private.prep_facts(a jsonb) returns text language sql stable set search_path to '' as $$
  select concat_ws('. ', 'Credit '||nullif(a->>'score',''),
    case a->>'credit_issue' when 'balances' then 'High card balances' when 'negatives' then 'Collections, charge-offs or late payments' when 'both' then 'High card balances and collections' when 'unsure' then 'Not sure what is on their credit' end,
    case a->>'pay_down' when 'now' then 'Can pay balances down now' when 'later' then 'Will pay balances down'||coalesce(' by '||to_char(private.prep_day(a->>'pay_by'),'FMMonth FMDD'),' later') when 'no' then 'Can''t pay balances down yet' end,
    'Makes $'||to_char(nullif(regexp_replace(a->>'monthly_income','\.\d*$|\D','','g'),'')::numeric,'FM999,999,999')||' a month', 'Pays $'||to_char(nullif(regexp_replace(a->>'monthly_debts','\.\d*$|\D','','g'),'')::numeric,'FM999,999,999')||' a month in debts',
    case a->>'income' when 'in_range' then 'DTI in range' when 'close' then 'DTI close' when 'low' then 'Income too low' when 'debts_high' then 'Debts too high' end,
    case a->>'taxes' when 'filed' then 'Taxes filed' when 'filing' then 'Filing taxes' when 'help' then 'Wants tax help' when 'plan_on_track' then 'Tax plan on track' when 'owes' then 'Owes back taxes' end,
    'Homes around $'||to_char(nullif(regexp_replace(a->>'price','\.\d*$|\D','','g'),'')::numeric,'FM999,999,999'),
    case a->>'funds' when 'saved' then 'Has the escrow money' when 'gift' then 'Escrow money is a gift'||coalesce(', by '||to_char(private.prep_day(a->>'funds_by'),'FMMonth FMDD'),'') when 'dated' then 'Escrow money by '||to_char(private.prep_day(a->>'funds_by'),'FMMonth FMDD') when 'none' then 'No date for the escrow money' end) $$;
create function private.prep_note_keep(p_id uuid) returns void language sql security definer set search_path to '' as $$
  insert into private.prep_notes as n (call_id, lead_id, at, note, answers, follow_at, outcome)
    select c.id, c.lead_id, c.created_at, c.result->>'note', coalesce(c.result->'said','{}'), (c.result->>'follow_at')::timestamptz, c.result->>'outcome'
    from private.welcome_calls c where c.id = p_id and c.kind = 'prep' and c.lead_id is not null and (c.result ? 'said' or c.result ? 'note' or c.result ? 'follow_at')
  on conflict (call_id) do update set note = excluded.note, answers = excluded.answers, follow_at = excluded.follow_at, outcome = excluded.outcome, updated_at = now() $$;

-- Ready: the money is in hand, or it is the first time they talk about it and it is 30 days out at most. After that, only money in hand counts.
-- Plus a 580, or the cash to pay card balances down now on a credit call. Outside credit calls, income and taxes both have to be in place.
drop function private.prep_is_ready(integer,text[],jsonb);
create function private.prep_is_ready(p_score integer, p_topics text[], a jsonb, p_again boolean) returns boolean language sql stable set search_path to '' as $$
  with f as (select private.prep_day(a->>'funds_by') - timezone('America/New_York',now())::date days, 'credit' = any(p_topics) credit,
      coalesce(a->>'income' in ('in_range','close'), false) income, coalesce(a->>'taxes' in ('filed','plan_on_track'), false) taxes)
  select coalesce(case a->>'funds' when 'saved' then true when 'gift' then coalesce(f.days,0) <= case when p_again then 0 else 30 end when 'dated' then not p_again and f.days between 0 and 30 end, false)
    and (coalesce(p_score, 0) >= 580 or f.credit and coalesce(a->>'pay_down' = 'now', false))
    and (f.credit or (f.income or f.taxes) and (f.income or not 'income' = any(p_topics)) and (f.taxes or not 'taxes' = any(p_topics))) from f $$;
revoke all on function private.prep_day(text), private.prep_facts(jsonb), private.prep_note_keep(uuid), private.prep_is_ready(integer,text[],jsonb,boolean) from public, anon, authenticated;

-- What she reads before she dials: the last three conversations, newest first.
create or replace function private.prep_brief(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('first',l.first_name,'topics',to_jsonb(private.prep_topics(l.id)),'score',nullif(l.credit_score,0),'price',nullif(l.home_price,0),'savings',l.assessment->>'savings_range',
    'answers',coalesce((select f.answers from private.prep_files f where f.lead_id = l.id),'{}'),'tank',exists (select 1 from private.credit_tank t where t.lead_id = l.id),
    'history',coalesce((select jsonb_agg(jsonb_build_object('on',to_char(timezone('America/New_York',n.at),'FMDay, FMMonth FMDD'),'note',n.note,'facts',private.prep_facts(n.answers),'answers',n.answers) order by n.at desc)
      from (select * from private.prep_notes z where z.lead_id = l.id order by z.at desc limit 3) n),'[]')) from public.prephub_leads l where l.id = p_lead $$;

do $do$
declare r record; d text;
begin
  for r in select * from (values
    ('public.prep_tool(uuid,text,jsonb)', $$card uuid; test boolean;$$, $$card uuid; test boolean; said jsonb; again boolean; live jsonb;$$),
    -- "again": they already talked about the money on an earlier call. "said": only what they told her on this call.
    ('public.prep_tool(uuid,text,jsonb)', $$  if p_action = 'answers' then$$, $$  said := coalesce(c.result->'said','{}');
  again := case when test then coalesce(c.result->'file'->'history'->0->'answers' ? 'funds', false) else exists (select 1 from private.prep_notes n where n.lead_id = c.lead_id and n.call_id <> c.id and n.answers ? 'funds') end;
  live := (a - '{funds,funds_by,pay_down}'::text[]) || said;
  if p_action = 'answers' then$$),
    ('public.prep_tool(uuid,text,jsonb)', $$and length(v) <= 60;
    a := a || keep;$$, $$and length(v) <= 60 and (k not in ('funds_by','pay_by') or private.prep_day(v) is not null);
    a := a || keep; said := said || keep; if keep->>'funds' in ('saved','none') or keep->>'funds' = 'gift' and not keep ? 'funds_by' then a := a - 'funds_by'; said := said - 'funds_by'; end if;
    live := (a - '{funds,funds_by,pay_down}'::text[]) || said;
    update private.welcome_calls set result = result || jsonb_build_object('said',said) where id = p_id; perform private.prep_note_keep(p_id);$$),
    ('public.prep_tool(uuid,text,jsonb)', $$return jsonb_build_object('saved',true,'dpa_ready',private.prep_is_ready(score, topics, a));$$,
      $$return jsonb_build_object('saved',true,'dpa_ready',private.prep_is_ready(score, topics, live, again)) || case when keep ?| array['funds','funds_by'] and not private.prep_is_ready(score, topics, live, again) then
      case when said->>'funds' = 'dated' and not said ? 'funds_by' then '{"next":"Ask for the date they will have it, then save funds_by."}'::jsonb
        when said->>'funds' in ('dated','gift') and (again or private.prep_day(said->>'funds_by') > timezone('America/New_York',now())::date + 30) then '{"next":"No specialist call yet. Set a check-in for the day they will have it, or right after."}'::jsonb else '{}'::jsonb end else '{}'::jsonb end;
  elsif p_action = 'note' then
    if btrim(coalesce(p->>'note','')) = '' then return '{"saved":false}'; end if;
    update private.welcome_calls set result = result || jsonb_build_object('note',left(btrim(p->>'note'),600)) where id = p_id; perform private.prep_note_keep(p_id); return '{"saved":true}';$$),
    ('public.prep_tool(uuid,text,jsonb)', $$if not private.prep_is_ready(score, topics, a) then$$, $$if not private.prep_is_ready(score, topics, live, again) then$$),
    ('public.prep_tool(uuid,text,jsonb)', $$when 'gift' then 'getting a gift for the escrow deposit'$$, $$when 'gift' then 'getting a gift for the escrow deposit'||coalesce(' by '||to_char(private.prep_day(said->>'funds_by'),'FMMonth FMDD'),'')$$),
    ('public.prep_tool(uuid,text,jsonb)', $$jsonb_build_object('follow_at',at_) where id = p_id;$$, $$jsonb_build_object('follow_at',at_) where id = p_id; perform private.prep_note_keep(p_id);$$),
    -- After the call: her notes go on the client's record, and a check-in nobody answered is tried again the next day, twice at most.
    ('public.prep_tool(uuid,text,jsonb)', $$    if c.result ? 'booking' then$$, $$    perform private.prep_note_keep(p_id);
    update public.lead_communications m set summary = left(concat_ws(' ', c.result->>'note', nullif(private.prep_facts(said),'')||'.'),500) where m.lead_id = c.lead_id and m.template_key = 'daisy_prep_call' and m.occurred_at = c.created_at and (c.result ? 'note' or said <> '{}');
    if c.result ? 'stopped' or c.result ? 'not_interested' then update private.prep_dates set status = 'moved' where lead_id = c.lead_id and status = 'set';
    elsif c.result ? 'follow' and (c.status <> 'done' or c.result->>'outcome' in ('voicemail','wrong_person')) then
      insert into private.prep_dates (lead_id, at, call_id, tries) select d.lead_id, d.at + interval '1 day', c.id, d.tries + 1 from private.prep_dates d where d.id = (c.result->>'follow')::uuid and d.tries < 2 on conflict do nothing;
    end if;
    if c.result ? 'booking' then$$)
  ) v(f, was, now_is) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not found once in %: %', r.f, r.was; end if;
    execute replace(d, r.was, r.now_is);
  end loop;
end $do$;
