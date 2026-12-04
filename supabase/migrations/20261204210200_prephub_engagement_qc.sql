create table public.prephub_engagement_call_reviews (
  call_id uuid primary key references public.daisy_crm_actions(id) on delete cascade,
  issue text not null,
  turn_number integer,
  quote text,
  evidence_mode text not null check(evidence_mode in ('ai','rule','no_transcript')),
  created_at timestamptz not null default now()
);
alter table public.prephub_engagement_call_reviews enable row level security;
revoke all on public.prephub_engagement_call_reviews from public,anon,authenticated;
grant select on public.prephub_engagement_call_reviews to authenticated;
grant select,insert,update on public.prephub_engagement_call_reviews to service_role;
create policy prephub_engagement_call_reviews_read on public.prephub_engagement_call_reviews for select to authenticated using(private.is_manager());

create function public.prephub_engagement_calls_to_review()
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) from (
    select a.id,a.result->'transcript' transcript,a.result->>'outcome' outcome,a.result->>'duration_seconds' seconds
    from public.daisy_crm_actions a join public.prephub_leads l on l.id=a.lead_id
    where a.kind='call' and a.status in ('completed','needs_review','failed') and a.provider_id is not null
      and a.executed_at between now()-interval '7 days' and now()-interval '2 minutes'
      and (coalesce(jsonb_typeof(a.result->'transcript'),'')='array' or a.updated_at<now()-interval '1 day')
      and l.assessment#>>'{manychat,is_test}' is distinct from 'true' and lower(l.first_name) not in ('qa','test')
      and not exists(select from public.prephub_engagement_call_reviews r where r.call_id=a.id)
    order by a.executed_at limit 10
  ) c;
$$;
revoke all on function public.prephub_engagement_calls_to_review() from public,anon,authenticated;
grant execute on function public.prephub_engagement_calls_to_review() to service_role;

create function public.prephub_engagement_hour(p_bucket timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  data jsonb;
  pending integer;
  new_problems integer;
  result text;
  calls integer;
  messages integer;
begin
  if p_bucket>now()-interval '1 hour' or p_bucket<now()-interval '1 day' then
    raise exception 'Select a completed hour from today';
  end if;
  if not pg_try_advisory_xact_lock(59209403) then return '{"busy":true}'; end if;
  data:=public.prephub_engagement_report(p_bucket,p_bucket+interval '1 hour');
  insert into public.prephub_engagement_reports(bucket_at,metrics) values(p_bucket,data)
  on conflict (bucket_at) do update set metrics=excluded.metrics;
  if (data->>'no_contact_after_five')::integer>0 then
    insert into public.prephub_engagement_proposals(key,category,problem,evidence,priority)
    values('first-touch:'||p_bucket,'Worker','New leads passed five minutes without a logged first touch.',
      jsonb_build_object('hour',p_bucket,'count',data->'no_contact_after_five'),90)
    on conflict(key) do update set evidence=excluded.evidence,last_seen_at=now();
  end if;
  if (data#>>'{manychat,errors}')::integer>0 then
    insert into public.prephub_engagement_proposals(key,category,problem,evidence,priority)
    values('manychat-sync:'||p_bucket,'Instagram','Review the failed ManyChat lead requests for this hour.',
      data->'manychat',82)
    on conflict(key) do update set evidence=excluded.evidence,last_seen_at=now();
  end if;
  insert into public.prephub_engagement_proposals(key,category,problem,evidence,priority)
  select 'message-delivery:'||p_bucket||':'||(m->>'template_key'),'Email / text','A message template has delivery failures.',
    m,84 from jsonb_array_elements(data->'messages') m where (m->>'failures')::integer>0
  on conflict(key) do update set evidence=excluded.evidence,last_seen_at=now();
  select count(*) into new_problems from public.prephub_engagement_proposals where first_seen_at>=p_bucket and status='review';
  select count(*) into pending from public.prephub_engagement_proposals where status='review';
  select coalesce(sum((m->>'sent')::integer),0) into messages from jsonb_array_elements(data->'messages') m;
  calls:=coalesce((data#>>'{calls,placed}')::int,0);
  if (now() at time zone 'America/New_York')::time between time '08:00' and time '20:05' then
    result:='PREPHUB hourly: '||(data->>'leads')||' leads, '||(data->>'engaged')||' engaged, '||
      (data->>'ready')||' ready, '||(data->>'applications')||' applications. '||messages||' messages, '||calls||' calls. '||
      (data->>'no_contact_after_five')||' missed 5 min. '||pending||' proposals.';
    if not (data->>'meta_connected')::boolean then result:=result||' Meta cost unavailable.'; end if;
    if new_problems>0 then result:=result||' Review new issues in Manager.'; end if;
    insert into public.prephub_audit_outbox(event_key,channel,purpose,subject,content)
    values('engagement-hour:'||p_bucket,'sms','summary','PREPHUB hourly results',result)
    on conflict(event_key,channel) do nothing;
  end if;
  return data;
end;
$$;
revoke all on function public.prephub_engagement_hour(timestamptz) from public,anon,authenticated;
grant execute on function public.prephub_engagement_hour(timestamptz) to service_role;
