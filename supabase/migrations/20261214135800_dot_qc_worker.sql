create table if not exists private.dot_qc_settings (
  singleton boolean primary key default true check(singleton),
  native_reply_coverage_since timestamptz,
  provider_holds_verified boolean not null default false
);
insert into private.dot_qc_settings(singleton) values(true) on conflict do nothing;

create table if not exists private.dot_qc_flags (
  contact_id text not null,
  issue text not null,
  source_event text not null,
  step text,
  occurred_at timestamptz not null,
  detected_at timestamptz not null default now(),
  primary key(contact_id,issue,source_event)
);
create index if not exists dot_qc_flags_date on private.dot_qc_flags(detected_at desc);
alter table private.dot_qc_settings enable row level security;
alter table private.dot_qc_flags enable row level security;
revoke all on private.dot_qc_settings,private.dot_qc_flags from public,anon,authenticated,service_role;

create or replace function private.dot_qc_normalize(p_value text) returns text
language sql immutable set search_path='' as $$
  select btrim(regexp_replace(lower(coalesce(p_value,'')),'[[:space:][:punct:]]+',' ','g'));
$$;

create or replace function private.dot_qc_detect(p_now timestamptz)
returns table(contact_id text,issue text,source_event text,step text,occurred_at timestamptz)
language sql stable set search_path='' as $$
  with recent as (
    select e.*,
      coalesce(nullif(e.step,''),(
        select h.step from private.dot_qc_events h where h.contact_id=e.contact_id
          and h.occurred_at<=e.occurred_at and h.step is not null order by h.occurred_at desc limit 1
      ),'unknown') as attributed_step
    from private.dot_qc_events e
    where e.occurred_at between p_now-interval '30 minutes' and p_now
      and coalesce(e.meta->>'pilot','false') <> 'true'
  ), pending as (
    select distinct on (e.contact_id) e.*
    from recent e cross join private.dot_qc_settings s
    where e.event_kind='inbound' and e.occurred_at>=s.native_reply_coverage_since
    order by e.contact_id,e.occurred_at desc,e.recorded_at desc
  )
  select e.contact_id,'restart',e.event_id,'step1',e.occurred_at
  from recent e
  where e.event_kind in ('step','step_sent') and e.step='step1'
    and exists (select 1 from private.dot_qc_events h
      where h.contact_id=e.contact_id and h.step='step1' and h.event_kind in ('step','step_sent')
      and h.occurred_at>=e.occurred_at-interval '7 days'
      and (h.occurred_at,h.recorded_at,h.event_id)<(e.occurred_at,e.recorded_at,e.event_id)
      and coalesce(h.meta->>'pilot','false')<>'true')
  union all
  select e.contact_id,'repeat',e.event_id,e.attributed_step,e.occurred_at
  from recent e
  where e.event_kind in ('outbound','step','step_sent') and e.meta->>'actor' in ('dot','manychat')
    and length(private.dot_qc_normalize(e.body))>=14
    and exists (select 1 from private.dot_qc_events h
      where h.contact_id=e.contact_id and h.event_kind in ('outbound','step','step_sent')
      and h.meta->>'actor' in ('dot','manychat') and coalesce(h.meta->>'pilot','false')<>'true'
      and h.occurred_at>=e.occurred_at-interval '2 hours'
      and (h.occurred_at,h.recorded_at,h.event_id)<(e.occurred_at,e.recorded_at,e.event_id)
      and private.dot_qc_normalize(h.body)=private.dot_qc_normalize(e.body))
  union all
  select e.contact_id,'no_answer',e.event_id,e.attributed_step,e.occurred_at
  from pending e
  where e.occurred_at<=p_now-interval '5 minutes'
    and not exists (select 1 from private.dot_qc_events h where h.contact_id=e.contact_id
      and h.event_kind in ('step','step_sent','outbound') and h.occurred_at>=e.occurred_at
      and coalesce(h.meta->>'source_event','') not in ('draft','pending'))
  union all
  select e.contact_id,'off_script',e.event_id,e.attributed_step,e.occurred_at
  from recent e
  where e.event_kind='outbound' and e.meta->>'actor'='dot'
    and (
      length(coalesce(e.body,''))-length(replace(coalesce(e.body,''),'?',''))>1
      or e.body~* '(social security number|mortgage rates|date of birth|bank account)'
      or (e.meta->>'route'='found_area' and
        (e.meta->>'card'='true' or coalesce(e.meta->>'buttons','0') not in ('0','false','[]')
           or coalesce(e.meta->>'quick_replies','0') not in ('0','false','[]')
           or coalesce(e.meta->>'text_messages','1') not in ('0','1')))
      or (e.body~* '^Excellent, [^!]+! PREPHUB shows' and coalesce(e.meta->>'first_name','')<>''
        and lower(substring(e.body from '^Excellent, ([^!]+)!'))<>lower(e.meta->>'first_name'))
      or (e.body~* 'PREPHUB shows.*(left|work on)' and e.meta->>'route' is distinct from 'found_area')
      or (e.meta->>'route'='found_area' and exists (
        select 1 from (values ('credit','credit'),('income|debt','income|debt|dti'),
          ('employment|work history','employment|work|job'),('tax','tax')) a(display_pattern,verified_pattern)
        where substring(e.body from 'work on: (.+)')~* a.display_pattern
          and not exists (select 1 from jsonb_array_elements_text(
            case when jsonb_typeof(e.meta->'verified_areas')='array' then e.meta->'verified_areas' else '[]'::jsonb end
          ) area where area~* a.verified_pattern)
      ))
    );
$$;

create or replace function public.dot_qc_scan() returns integer
language plpgsql security definer set search_path='' as $$
declare found_count integer;
begin
  if not pg_try_advisory_xact_lock(93610414) then return 0; end if;
  with flagged as (
    insert into private.dot_qc_flags(contact_id,issue,source_event,step,occurred_at)
      select d.contact_id,d.issue,d.source_event,d.step,d.occurred_at from private.dot_qc_detect(now()) d
      on conflict do nothing
      returning *
  ), attempted as (
    insert into private.dot_qc_incidents(contact_id,issue,step,source_event,coverage_started_at)
      select distinct on (contact_id) contact_id,issue,step,source_event,
        (select native_reply_coverage_since from private.dot_qc_settings)
      from flagged order by contact_id,case issue when 'restart' then 1 when 'repeat' then 2 when 'off_script' then 3 else 4 end,occurred_at desc
      on conflict do nothing
      returning 1
  ) select count(*)::integer into found_count from flagged;
  return found_count;
end;
$$;

create or replace function public.dot_qc_next_work() returns setof jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id',i.id,'contact_id',i.contact_id,'issue',i.issue,'step',i.step,'source_event',i.source_event,
    'tagged_at',i.tagged_at,'draft',i.draft,'posted_at',i.posted_at,'approval_id',i.approval_id,
    'send_status',i.send_status,'send_started_at',i.send_started_at,
    'history',(select coalesce(jsonb_agg(jsonb_build_object('direction',h.event_kind,'body',h.body,'occurred_at',h.occurred_at) order by h.occurred_at),'[]'::jsonb)
      from (select e.event_kind,e.body,e.occurred_at from private.dot_qc_events e where e.contact_id=i.contact_id
        and e.event_kind in ('inbound','outbound') and e.body is not null order by e.occurred_at desc limit 8) h)
  ) from private.dot_qc_incidents i left join private.doug_approvals a on a.id=i.approval_id
  where i.released_at is null
    and (select provider_holds_verified from private.dot_qc_settings)
    and (
    i.tagged_at is null or i.draft is null or i.posted_at is null
    or (i.approval_id is not null and a.decision in ('YES','NO') and i.send_status is null and i.send_started_at is null)
    or i.send_status='sent')
  order by i.raised_at limit 15;
$$;

create or replace function public.dot_qc_mark_tag(p_id uuid,p_released boolean default false) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_released then
    update private.dot_qc_incidents set released_at=now()
      where id=p_id and send_status='sent' and released_at is null;
  else
    update private.dot_qc_incidents set tagged_at=coalesce(tagged_at,now()) where id=p_id and released_at is null;
  end if;
  return found;
end;
$$;

create or replace function public.dot_qc_save_draft(p_id uuid,p_draft text,p_context_at timestamptz) returns boolean
language plpgsql security definer set search_path='' as $$
declare r private.dot_qc_incidents;
begin
  if p_draft is null or char_length(p_draft) not between 1 and 92 or p_draft~'[[:cntrl:]]' then return false; end if;
  update private.dot_qc_incidents set draft=p_draft,draft_context_at=coalesce(p_context_at,raised_at),posted_at=now()
    where id=p_id and released_at is null and draft is null returning * into r;
  if not found then return false; end if;
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
    values('dot-qc:'||r.id,'approval_needed','Dot QC Watch',
      left('QC '||replace(upper(r.issue),'_',' ')||' at '||coalesce(r.step,'unknown')||'. Draft only; no reply has been sent.',240),
      'Draft: '||r.draft,'logged') on conflict(event_key) do nothing;
  return true;
end;
$$;

-- A routine card is visible in Lifestyle 6. Only unanswered conversations with
-- complete instrumentation and a confirmed hold become eligible for one text.
create or replace function public.dot_qc_approve_queue() returns integer
language plpgsql security definer set search_path='' as $$
declare r private.dot_qc_incidents; approval uuid; n integer:=0; unanswered boolean;
begin
  if not (select provider_holds_verified from private.dot_qc_settings) then return 0; end if;
  for r in select * from private.dot_qc_incidents where released_at is null and tagged_at is not null
    and draft is not null and approval_id is null order by raised_at limit 15 for update skip locked loop
    approval := (public.doug_approval_create('dot-qc',r.id::text,'publish_business_content','Send Instagram reply: '||r.draft,'routine')->>'id')::uuid;
    update private.dot_qc_incidents set approval_id=approval where id=r.id;
    n:=n+1;
  end loop;

  for r in select * from private.dot_qc_incidents where released_at is null and tagged_at is not null
    and coverage_started_at is not null and approval_id is not null and send_status is null
    and draft_context_at<=now()-interval '15 minutes'
    and draft_context_at>=coverage_started_at
    order by raised_at limit 15 for update skip locked loop
    select exists(
      select 1 from private.dot_qc_events e where e.contact_id=r.contact_id and e.event_kind='inbound'
        and e.occurred_at=r.draft_context_at and e.occurred_at>=r.coverage_started_at
        and not exists(select 1 from private.dot_qc_events h where h.contact_id=e.contact_id
          and h.event_kind in ('inbound','outbound','step','step_sent')
          and (h.occurred_at,h.recorded_at,h.event_id)>(e.occurred_at,e.recorded_at,e.event_id))
    ) into unanswered;
    if unanswered and exists(select 1 from private.doug_approvals a
      where a.id=r.approval_id and a.decision is null and a.expires_at>now()) then
      insert into private.doug_approval_notices(approval_id,kind,due_at)
        values(r.approval_id,'initial',now()) on conflict do nothing;
    end if;
  end loop;
  return n;
end;
$$;

create or replace function private.dot_qc_no_approval_reminder() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.kind='reminder' and exists(select 1 from private.doug_approvals where id=new.approval_id and worker='dot-qc')
    then return null;
  end if;
  return new;
end;
$$;
create or replace trigger dot_qc_single_notice before insert on private.doug_approval_notices
  for each row execute function private.dot_qc_no_approval_reminder();

create or replace function public.dot_qc_claim_send(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r private.dot_qc_incidents; decision text;
begin
  select i.* into r from private.dot_qc_incidents i
    where i.id=p_id and i.released_at is null and i.send_status is null and i.send_started_at is null
      and i.tagged_at is not null and i.draft is not null for update;
  if not found then return null; end if;
  select a.decision into decision from private.doug_approvals a
    where a.id=r.approval_id and a.worker='dot-qc' and a.expires_at>now();
  if decision is null then return null; end if;
  if decision='NO' then
    update private.dot_qc_incidents set send_status='declined' where id=p_id;
    return null;
  end if;
  if not exists(select 1 from private.ig_dm_conversations t where t.contact_id::text=r.contact_id
    and t.last_dm_at>now()-interval '23 hours') and not exists (select 1 from private.dot_qc_events e
      where e.contact_id=r.contact_id and e.event_kind='inbound' and e.occurred_at>now()-interval '23 hours') then
    update private.dot_qc_incidents set send_status='expired' where id=p_id;
    return null;
  end if;
  if exists(select 1 from private.dot_qc_events e where e.contact_id=r.contact_id and e.occurred_at>r.draft_context_at
      and e.event_kind in ('inbound','outbound','step','step_sent')) then
    update private.dot_qc_incidents set send_status='stale' where id=p_id;
    return null;
  end if;
  update private.dot_qc_incidents set send_started_at=now() where id=p_id;
  return jsonb_build_object('contact_id',r.contact_id,'draft',r.draft);
end;
$$;

create or replace function public.dot_qc_finish_send(p_id uuid,p_result text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_result not in ('sent','failed','uncertain') then return false; end if;
  update private.dot_qc_incidents set send_status=p_result
    where id=p_id and send_started_at is not null and send_status is null;
  return found;
end;
$$;

create or replace function public.dot_qc_daily() returns boolean
language plpgsql security definer set search_path='' as $$
declare eastern timestamp:=now() at time zone 'America/New_York'; report_day date; since timestamptz; until_at timestamptz; counts text; steps text;
begin
  if date_part('hour',eastern)<18 then return false; end if;
  report_day:=eastern::date;
  since:=report_day::timestamp at time zone 'America/New_York';
  until_at:=(report_day+1)::timestamp at time zone 'America/New_York';
  select string_agg(replace(upper(issue),'_',' ')||' '||amount,', ' order by issue) into counts
    from (select issue,count(*) as amount from private.dot_qc_flags where detected_at>=since and detected_at<until_at group by issue) q;
  select string_agg(step||' ('||amount||')',', ' order by amount desc,step) into steps
    from (select left(coalesce(step,'unknown'),35) as step,count(*) as amount from private.dot_qc_flags
      where detected_at>=since and detected_at<until_at group by 1 order by 2 desc,1 limit 4) q;
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
    values('dot-qc-daily:'||report_day,'daily_status','Dot QC Watch',
      left('Flags: '||coalesce(counts,'none in observed events')||'. Steps: '||coalesce(steps,'none')||'.',240),
      case when (select native_reply_coverage_since is null from private.dot_qc_settings)
        then 'Native reply coverage is incomplete. No-answer alerts and owner texts are paused.'
        else 'Review the flagged Backbone steps and approval drafts.' end,'logged')
    on conflict(event_key) do nothing;
  return found;
end;
$$;

create or replace function public.dot_qc_worker_auth(p_digest text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from vault.decrypted_secrets
    where name='dot_qc_worker_secret' and encode(sha256(convert_to(decrypted_secret,'UTF8')),'hex')=p_digest);
$$;

revoke execute on function public.dot_qc_scan(),public.dot_qc_next_work(),public.dot_qc_mark_tag(uuid,boolean),
  public.dot_qc_save_draft(uuid,text,timestamptz),public.dot_qc_approve_queue(),public.dot_qc_claim_send(uuid),
  public.dot_qc_finish_send(uuid,text),public.dot_qc_daily(),public.dot_qc_worker_auth(text)
from public,anon,authenticated;
grant execute on function public.dot_qc_scan(),public.dot_qc_next_work(),public.dot_qc_mark_tag(uuid,boolean),
  public.dot_qc_save_draft(uuid,text,timestamptz),public.dot_qc_approve_queue(),public.dot_qc_claim_send(uuid),
  public.dot_qc_finish_send(uuid,text),public.dot_qc_daily(),public.dot_qc_worker_auth(text)
to service_role;

do $$
begin
  if not exists(select 1 from vault.secrets where name='dot_qc_worker_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''),'dot_qc_worker_secret');
  end if;
end;
$$;

select cron.schedule('dot-qc-watch','* * * * *',$job$
  select net.http_post(
    url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/dot-qc-watch',
    headers:=jsonb_build_object('Content-Type','application/json','x-dot-qc-key',s.decrypted_secret),
    body:='{}'::jsonb,timeout_milliseconds:=45000)
  from vault.decrypted_secrets s where s.name='dot_qc_worker_secret';
$job$);
