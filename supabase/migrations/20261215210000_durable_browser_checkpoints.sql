alter table private.doug_browser_jobs
  add column checkpoint text check (length(checkpoint)<=100000),
  add column submission_started_at timestamptz,
  add column submission_lease_id uuid,
  add column submission_result jsonb;

create or replace function private.doug_browser_job_finish(p_id uuid, p_state text, p_summary text) returns void
language plpgsql set search_path = '' as $$
begin
  update private.doug_approval_continuations c set completed_at=now(),
    outcome=case when p_state='completed' then 'completed' else 'blocked' end
    from private.doug_browser_jobs j where j.ticket_id=p_id and c.approval_id=j.approval_id
      and c.completed_at is null;
  update private.doug_browser_jobs set phase='done', answer=null, prompt=null, checkpoint=null, lease_id=null, lease_until=null
    where ticket_id=p_id;
  update private.doug_worker_tickets set state=p_state, progress=left(p_summary, 450), evidence=left(p_summary, 450),
    updated_at=now() where id=p_id;
  perform private.lifestyle_agents_publish();
end;
$$;

create or replace function public.doug_browser_runner(p_key text, p_action text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  j private.doug_browser_jobs;
  t private.doug_worker_tickets;
  approval jsonb;
  decision_value text;
  result text := left(regexp_replace(btrim(coalesce(p_data->>'result','')), '[[:cntrl:]]+', ' ', 'g'),400);
  outcome text := p_data->>'status';
  saved_checkpoint text := p_data->>'checkpoint';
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
    if j.phase='approve' and j.submission_result is not null then
      perform private.doug_browser_job_finish(j.ticket_id,
        case when j.submission_result->>'status'='complete' then 'completed' else 'blocked' end,
        j.submission_result->>'result');
      return jsonb_build_object('status','idle');
    end if;
    if j.phase='approval' then
      select a.decision into decision_value from private.doug_approvals a where a.id=j.approval_id;
      if decision_value is not null then
        update private.doug_browser_jobs b set phase=case when decision_value='YES' then 'approve' else 'cancel' end,
        step_id=gen_random_uuid(), lease_id=null, lease_until=null, expires_at=now()+interval '25 minutes'
        where b.ticket_id=j.ticket_id returning b.* into j;
      end if;
    end if;
    if j.lease_until>now() then return jsonb_build_object('status','waiting'); end if;
    if j.expires_at<=now() then
      update private.doug_approvals set expires_at=now() where doug_approvals.id=j.approval_id and decision is null and expires_at>now();
      perform private.doug_browser_job_finish(j.ticket_id,'blocked',
        case
          when j.phase='question' then 'Browser job expired after 72 hours without a text reply.'
          when j.phase='approval' then 'Browser job expired after 72 hours without a YES or NO decision.'
          when j.submission_started_at is not null then 'The browser submission outcome is unknown. Check PrepHub before retrying.'
          else 'The browser could not recover this job before the processing deadline.' end);
      return jsonb_build_object('status','idle');
    end if;
    if j.phase='approval' then return jsonb_build_object('status','waiting'); end if;
    if j.phase='question' then
      return jsonb_build_object('status',case when j.question_send is null then 'notify' else 'waiting' end,'ticket_id',j.ticket_id);
    end if;
    if j.phase in ('answer','next','approve') and j.checkpoint is null then
      perform private.doug_browser_job_finish(j.ticket_id,'blocked',
        'The browser job has no saved checkpoint. It could not resume safely.');
      return jsonb_build_object('status','idle');
    end if;
    update private.doug_browser_jobs b set lease_id=gen_random_uuid(), lease_until=now()+interval '180 seconds',
      expires_at=coalesce(b.expires_at,now()+interval '25 minutes')
      where b.ticket_id=j.ticket_id returning b.* into j;
    return jsonb_build_object('status','ready','ticket_id',j.ticket_id,'step_id',j.step_id,
      'lease_id',j.lease_id,'proof',j.proof,'action',j.phase,'goal',j.goal,'checkpoint',j.checkpoint,
      'answer',case when j.phase='answer' then j.answer end);
  end if;

  if p_action='browse_finish' then
    select * into j from private.doug_browser_jobs b where b.ticket_id=job_id_param
      and b.lease_id=(p_data->>'lease_id')::uuid and b.lease_until>now();
    if not found then return jsonb_build_object('status','stale'); end if;
    if outcome='retry' then
      update private.doug_browser_jobs set lease_until=now()+interval '8 seconds' where ticket_id=job_id_param;
    elsif outcome in ('continue','question','approval')
      and (saved_checkpoint is null or length(saved_checkpoint) not between 38 and 100000 or saved_checkpoint !~ '^[A-Za-z0-9_-]+$') then
      perform private.doug_browser_job_finish(job_id_param,'blocked',
        'The browser did not provide a valid recovery checkpoint. The job could not pause safely.');
    elsif outcome='continue' and j.phase in ('start','answer','next') then
      update private.doug_browser_jobs set phase='next', step_id=gen_random_uuid(), answer=null, checkpoint=saved_checkpoint,
        lease_id=null, lease_until=null where ticket_id=job_id_param;
    elsif j.phase='cancel' then
      perform private.doug_browser_job_finish(job_id_param,'declined','You declined the browser action. The job was cancelled.');
    elsif outcome='question' and j.phase in ('start','answer','next') and result<>'' and j.questions < (case when j.proof then 1 else 5 end) then
      update private.doug_browser_jobs set phase='question', prompt=result, questions=questions+1, checkpoint=saved_checkpoint,
        expires_at=now()+interval '72 hours',
        question_send=null, answer=null, lease_id=null, lease_until=null where ticket_id=job_id_param;
      update private.doug_worker_tickets set progress='Waiting for your text reply to a browser question.', updated_at=now()
        where doug_worker_tickets.id=job_id_param;
      perform private.lifestyle_agents_publish();
    elsif outcome='approval' and j.phase in ('start','answer','next') and result<>'' and j.approvals=0 then
      approval := public.doug_approval_create('browser',j.step_id::text,'browser_protected_action',left(result,115),'critical');
      update private.doug_approvals set expires_at=now()+interval '72 hours' where doug_approvals.id=(approval->>'id')::uuid;
      update private.doug_browser_jobs set phase='approval', approval_id=(approval->>'id')::uuid, approvals=approvals+1,
        checkpoint=saved_checkpoint, expires_at=now()+interval '72 hours',
        answer=null, prompt=null, lease_id=null, lease_until=null where ticket_id=job_id_param;
      update private.doug_worker_tickets set state='awaiting_approval', progress=result, updated_at=now()
        where doug_worker_tickets.id=job_id_param;
      perform private.lifestyle_agents_publish();
    elsif outcome='complete' and j.phase='approve' and coalesce(j.submission_result->>'status','')<>'complete' then
      perform private.doug_browser_job_finish(job_id_param,'blocked',
        'The browser did not record a durable DPA submission receipt. Check PrepHub before retrying.');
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
    update private.doug_browser_jobs set question_send='sending', expires_at=greatest(expires_at,now()+interval '72 hours')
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

create or replace function public.doug_browser_text_reply(p_sid text,p_body text) returns boolean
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
    expires_at=now()+interval '25 minutes', lease_id=null, lease_until=null where ticket_id=j.ticket_id;
  update private.doug_worker_tickets set progress='Helix received your browser reply.', updated_at=now() where id=j.ticket_id;
  perform private.lifestyle_agents_publish();
  return true;
end;
$$;

create function public.doug_browser_text_reply_route(p_sid text,p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare target uuid; duplicate boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('doug-browser-queue-v1',0));
  select ticket_id into target from private.doug_browser_sms_replies where sid=p_sid;
  duplicate := found;
  if target is null and public.doug_browser_text_reply(p_sid,p_body) then
    select ticket_id into target from private.doug_browser_sms_replies where sid=p_sid;
  end if;
  return jsonb_build_object('ticket_id',target,'duplicate',duplicate);
end;
$$;
revoke all on function public.doug_browser_text_reply_route(text,text) from public,anon,authenticated;
grant execute on function public.doug_browser_text_reply_route(text,text) to service_role;

-- The browser receives only a short-lived, job-scoped lease following an owner YES.
-- It cannot create approvals, change their decisions, or obtain other queue credentials.
create function public.doug_browser_submission_permit(
  p_job uuid, p_step uuid, p_lease uuid, p_action text, p_result jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare j private.doug_browser_jobs;
begin
  select b.* into j from private.doug_browser_jobs b
    where b.ticket_id=p_job and b.step_id=p_step and b.phase='approve'
    and exists(select 1 from private.doug_approvals a where a.id=b.approval_id and a.decision='YES')
    for update;
  if not found then return jsonb_build_object('status','denied'); end if;

  if p_action='record' and j.submission_lease_id=p_lease and p_result->>'status' in ('complete','blocked')
    and jsonb_typeof(p_result->'result')='string' and length(p_result->>'result') between 1 and 400 then
    update private.doug_browser_jobs set submission_result=coalesce(submission_result,
      jsonb_build_object('status',p_result->>'status','result',p_result->>'result'))
      where ticket_id=p_job;
    return jsonb_build_object('status','recorded');
  end if;

  if p_action is distinct from 'claim' or p_lease is null or j.lease_id is distinct from p_lease or j.lease_until<=now() then
    return jsonb_build_object('status','denied');
  end if;
  if j.submission_result is not null then
    return jsonb_build_object('status','recorded','result',j.submission_result);
  end if;
  if j.submission_started_at is not null then return jsonb_build_object('status','used'); end if;
  update private.doug_browser_jobs set submission_started_at=now(),submission_lease_id=p_lease where ticket_id=p_job;
  return jsonb_build_object('status','allowed');
end;
$$;
revoke all on function public.doug_browser_submission_permit(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.doug_browser_submission_permit(uuid,uuid,uuid,text,jsonb) to service_role;
notify pgrst, 'reload schema';
