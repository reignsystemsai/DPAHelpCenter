create index daisy_call_history_order on public.daisy_crm_actions ((coalesce(executed_at,created_at)) desc,id desc)
where kind='call' and (provider_id is not null or status in ('executing','submitted','completed','needs_review'));

create index helux_communication_history_order on public.lead_communications (occurred_at desc,id desc)
where channel='call' and provider='helux';

create function public.prephub_call_history_page(p_before timestamptz,p_before_id uuid,p_limit integer)
returns table(call_id uuid,call_time timestamptz,record jsonb)
language sql stable set search_path='' as $$
  select entries.call_id,entries.call_time,entries.record from (
    (select a.id as call_id,coalesce(a.executed_at,a.created_at) as call_time,
      jsonb_build_object('id',a.id,'lead_id',a.lead_id,'source','manager','status',a.status,
        'provider_id',a.provider_id,'created_at',a.created_at,'executed_at',a.executed_at,
        'payload',jsonb_build_object('recipient',a.payload->'recipient','caller_settings',a.payload->'caller_settings','content',
          jsonb_build_object('recording_requested',a.payload#>'{content,recording_requested}')),
        'result',a.result,'prephub_leads',jsonb_build_object('first_name',l.first_name,'last_name',l.last_name)) record
      from public.daisy_crm_actions a left join public.prephub_leads l on l.id=a.lead_id
      where a.kind='call' and (a.provider_id is not null or a.status in ('executing','submitted','completed','needs_review'))
        and (p_before is null or (coalesce(a.executed_at,a.created_at),a.id)<(p_before,p_before_id))
      order by coalesce(a.executed_at,a.created_at) desc,a.id desc limit least(greatest(p_limit,1),51))
    union all
    (select c.id,c.occurred_at,
      jsonb_build_object('id',c.id,'lead_id',c.lead_id,'source','helux','direction',c.direction,'status',c.status,
        'provider_id',c.provider_message_id,'created_at',c.occurred_at,
        'result',jsonb_build_object('summary',c.summary,'call_status',c.status,'recording_status','unconfirmed'),
        'payload',jsonb_build_object('content','{}'::jsonb),'prephub_leads',jsonb_build_object('first_name',l.first_name,'last_name',l.last_name))
      from public.lead_communications c left join public.prephub_leads l on l.id=c.lead_id
      where c.channel='call' and c.provider='helux'
        and (p_before is null or (c.occurred_at,c.id)<(p_before,p_before_id))
      order by c.occurred_at desc,c.id desc limit least(greatest(p_limit,1),51))
  ) entries order by entries.call_time desc,entries.call_id desc limit least(greatest(p_limit,1),51);
$$;
revoke all on function public.prephub_call_history_page(timestamptz,uuid,integer) from public,anon,authenticated;
grant execute on function public.prephub_call_history_page(timestamptz,uuid,integer) to service_role;
