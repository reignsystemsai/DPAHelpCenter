alter table private.doug_approvals drop constraint doug_approvals_action_check;
alter table private.doug_approvals add constraint doug_approvals_action_check check (action in (
  'instagram_dm_cutover','partner_referral_release','release_business_feature','publish_business_content',
  'approve_invoice_draft','browser_protected_action'
));

create table private.doug_browser_jobs (
  ticket_id uuid primary key references private.doug_worker_tickets(id),
  goal text not null check (length(goal) between 1 and 2000),
  phase text not null default 'start' check (phase in ('start','question','answer','next','approval','approve','cancel','done')),
  step_id uuid not null default gen_random_uuid(),
  lease_id uuid,
  lease_until timestamptz,
  expires_at timestamptz,
  prompt text,
  answer text,
  question_send text check (question_send in ('sending','sent','uncertain','failed')),
  approval_id uuid references private.doug_approvals(id),
  questions integer not null default 0,
  approvals integer not null default 0,
  proof boolean not null default false,
  created_at timestamptz not null default now()
);
create table private.doug_browser_sms_replies (
  sid text primary key,
  ticket_id uuid not null references private.doug_browser_jobs(ticket_id)
);
alter table private.doug_browser_jobs enable row level security;
alter table private.doug_browser_sms_replies enable row level security;
revoke all on private.doug_browser_jobs, private.doug_browser_sms_replies from public, anon, authenticated, service_role;

create function private.doug_browser_job_finish(p_id uuid, p_state text, p_summary text) returns void
language plpgsql set search_path = '' as $$
begin
  update private.doug_approval_continuations c set completed_at=now(),
    outcome=case when p_state='completed' then 'completed' else 'blocked' end
    from private.doug_browser_jobs j where j.ticket_id=p_id and c.approval_id=j.approval_id
      and c.completed_at is null;
  update private.doug_browser_jobs set phase='done', answer=null, prompt=null, lease_id=null, lease_until=null
    where ticket_id=p_id;
  update private.doug_worker_tickets set state=p_state, progress=left(p_summary, 450), evidence=left(p_summary, 450),
    updated_at=now() where id=p_id;
  perform private.lifestyle_agents_publish();
end;
$$;

create function public.doug_browser_runner(p_key text, p_action text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  j private.doug_browser_jobs;
  t private.doug_worker_tickets;
  approval jsonb;
  decision_value text;
  result text := left(regexp_replace(btrim(coalesce(p_data->>'result','')), '[[:cntrl:]]+', ' ', 'g'),400);
  outcome text := p_data->>'status';
  job_id_param uuid := nullif(p_data->>'ticket_id','')::uuid;
begin
  if not coalesce(private.doug_render_agent_key_ok(p_key),false) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('doug-browser-queue-v1',0));
  if p_action='browse_enqueue' then
    select * into t from private.doug_worker_tickets w where w.id=job_id_param and w.state='queued'
      and w.assigned_agent in ('helix','dispatcher') for update;
    if not found then return jsonb_build_object('status','skipped'); end if;
    insert into private.doug_browser_jobs(ticket_id,goal,proof)
      values(job_id_param,t.request,t.request ~* '^\s*(helix[, ]+)?browse proof\s*:');
    update private.doug_worker_tickets set assigned_agent='helix', state='running',
      route_reason='Helix routed this as a BROWSE job.', progress='Browser job queued.', updated_at=now() where doug_worker_tickets.id=job_id_param;
    perform private.lifestyle_agents_publish();
    return jsonb_build_object('status','queued');
  end if;

  if p_action='browse_claim' then
    select * into j from private.doug_browser_jobs where phase<>'done'
      order by (expires_at is null),created_at,ticket_id limit 1;
    if not found then return jsonb_build_object('status','idle'); end if;
    if j.expires_at<=now() then
      update private.doug_approvals set expires_at=now() where doug_approvals.id=j.approval_id and decision is null and expires_at>now();
      perform private.doug_browser_job_finish(j.ticket_id,'blocked',
        case when j.phase='approve' then 'The browser submission outcome is unknown. Check PrepHub before retrying.'
          else 'The browser job expired while waiting to continue.' end);
      return jsonb_build_object('status','idle');
    end if;
    if j.phase='question' then
      return jsonb_build_object('status',case when j.question_send is null then 'notify' else 'waiting' end,'ticket_id',j.ticket_id);
    end if;
    if j.phase='approval' then
      select a.decision into decision_value from private.doug_approvals a where a.id=j.approval_id;
      if decision_value is null then return jsonb_build_object('status','waiting'); end if;
      update private.doug_browser_jobs b set phase=case when decision_value='YES' then 'approve' else 'cancel' end,
        step_id=gen_random_uuid(), lease_id=null, lease_until=null
        where b.ticket_id=j.ticket_id returning b.* into j;
    end if;
    if j.lease_until>now() then return jsonb_build_object('status','waiting'); end if;
    update private.doug_browser_jobs b set lease_id=gen_random_uuid(), lease_until=now()+interval '100 seconds',
      expires_at=coalesce(b.expires_at,now()+interval '25 minutes')
      where b.ticket_id=j.ticket_id returning b.* into j;
    return jsonb_build_object('status','ready','ticket_id',j.ticket_id,'step_id',j.step_id,
      'lease_id',j.lease_id,'proof',j.proof,'action',j.phase,'goal',case when j.phase='start' then j.goal end,
      'answer',case when j.phase='answer' then j.answer end);
  end if;

  if p_action='browse_finish' then
    select * into j from private.doug_browser_jobs b where b.ticket_id=job_id_param
      and b.lease_id=(p_data->>'lease_id')::uuid and b.lease_until>now();
    if not found then return jsonb_build_object('status','stale'); end if;
    if outcome='retry' then
      update private.doug_browser_jobs set lease_until=now()+interval '8 seconds' where ticket_id=job_id_param;
    elsif outcome='continue' and j.phase in ('start','answer','next') then
      update private.doug_browser_jobs set phase='next', step_id=gen_random_uuid(), answer=null,
        lease_id=null, lease_until=null where ticket_id=job_id_param;
    elsif j.phase='cancel' then
      perform private.doug_browser_job_finish(job_id_param,'declined','You declined the browser action. The job was cancelled.');
    elsif outcome='question' and j.phase in ('start','answer','next') and result<>'' and j.questions < (case when j.proof then 1 else 5 end) then
      update private.doug_browser_jobs set phase='question', prompt=result, questions=questions+1,
        question_send=null, answer=null, lease_id=null, lease_until=null where ticket_id=job_id_param;
      update private.doug_worker_tickets set progress='Waiting for your text reply to a browser question.', updated_at=now()
        where doug_worker_tickets.id=job_id_param;
      perform private.lifestyle_agents_publish();
    elsif outcome='approval' and j.phase in ('start','answer','next') and result<>'' and j.approvals=0 then
      approval := public.doug_approval_create('browser',j.step_id::text,'browser_protected_action',left(result,115),'critical');
      update private.doug_approvals set expires_at=j.expires_at where doug_approvals.id=(approval->>'id')::uuid;
      update private.doug_browser_jobs set phase='approval', approval_id=(approval->>'id')::uuid, approvals=approvals+1,
        answer=null, prompt=null, lease_id=null, lease_until=null where ticket_id=job_id_param;
      update private.doug_worker_tickets set state='awaiting_approval', progress=result, updated_at=now()
        where doug_worker_tickets.id=job_id_param;
      perform private.lifestyle_agents_publish();
    elsif outcome='complete' then
      perform private.doug_browser_job_finish(job_id_param,'completed',coalesce(nullif(result,''),'Browser task completed.'));
    else
      perform private.doug_browser_job_finish(job_id_param,'blocked',case when outcome='question'
        then 'The browser still needs information after reaching the text limit.'
        else coalesce(nullif(result,''),'Browser could not complete the task.') end);
    end if;
    return jsonb_build_object('status','recorded');
  end if;

  if p_action='browse_question_claim' then
    update private.doug_browser_jobs set question_send='sending'
      where ticket_id=job_id_param and phase='question' and expires_at>now() and question_send is null returning * into j;
    return jsonb_build_object('prompt',j.prompt,'step_id',j.step_id);
  end if;
  if p_action='browse_question_sent' and outcome in ('sent','uncertain','failed') then
    update private.doug_browser_jobs set question_send=outcome where ticket_id=job_id_param and phase='question'
      and step_id=(p_data->>'step_id')::uuid and question_send='sending';
    if found and outcome='failed' then
      perform private.doug_browser_job_finish(job_id_param,'blocked','The browser question could not be texted.');
    end if;
    return jsonb_build_object('status','recorded');
  end if;
  return null;
end;
$$;

create function public.doug_browser_text_reply(p_sid text,p_body text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  j private.doug_browser_jobs;
begin
  if coalesce(p_sid,'') !~* '^SM[0-9a-f]{32}$' or coalesce(length(btrim(p_body)),0) not between 1 and 1200 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('doug-browser-queue-v1',0));
  if exists(select 1 from private.doug_browser_sms_replies where sid=p_sid) then return true; end if;
  select * into j from private.doug_browser_jobs where phase='question' and expires_at>now()
    and question_send in ('sending','sent','uncertain') limit 1;
  if not found then return false; end if;
  insert into private.doug_browser_sms_replies(sid,ticket_id) values(p_sid,j.ticket_id);
  update private.doug_browser_jobs set phase='answer', answer=btrim(p_body), prompt=null, step_id=gen_random_uuid(),
    lease_id=null, lease_until=null where ticket_id=j.ticket_id;
  update private.doug_worker_tickets set progress='Helix received your browser reply.', updated_at=now() where id=j.ticket_id;
  perform private.lifestyle_agents_publish();
  return true;
end;
$$;

revoke all on function private.doug_browser_job_finish(uuid,text,text) from public, anon, authenticated, service_role;
revoke all on function public.doug_browser_runner(text,text,jsonb),public.doug_browser_text_reply(text,text) from public,anon,authenticated;
grant execute on function public.doug_browser_runner(text,text,jsonb),public.doug_browser_text_reply(text,text) to service_role;
notify pgrst, 'reload schema';
