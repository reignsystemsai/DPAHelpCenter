alter table public.prephub_dot_ig_agent_thread
  add column conversation_stage text not null default 'new'
    check (conversation_stage in ('new','state_asked','state_known','opener_sent','assessment_started',
      'score_shared','gap_named','plan_chosen','start_date_set','score_100','live_invited','handoff')),
  add column last_dm_at timestamptz;

create function private.prephub_dot_ig_reply_progress()
returns trigger language plpgsql set search_path = '' as $$
declare
  proposed_stage text := new.fields->>'__dot_stage';
begin
  new.fields := new.fields - '__dot_stage';
  if jsonb_array_length(new.history) > jsonb_array_length(old.history)
      and new.history->-1->>'role' = 'assistant' then
    new.last_dm_at := statement_timestamp();
    if proposed_stage is not null then new.conversation_stage := proposed_stage; end if;
    if new.opener_sent and not old.opener_sent then new.conversation_stage := 'opener_sent'; end if;
    if new.handoff then new.conversation_stage := 'handoff'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.prephub_dot_ig_reply_progress() from public, anon, authenticated;

create trigger prephub_dot_ig_reply_progress
before update on public.prephub_dot_ig_agent_thread
for each row execute function private.prephub_dot_ig_reply_progress();

create function private.prephub_dot_ig_sync_lead_progress()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  with matching as (
    select l.id
    from public.prephub_leads l
    left join public.lead_operations o on o.lead_id = l.id
    where l.assessment #>> '{manychat,manychat_contact_id}' = new.contact_id
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  )
  update public.prephub_leads l
  set assessment = jsonb_set(coalesce(l.assessment,'{}'::jsonb),'{dot_ig}',
    jsonb_build_object('conversation_stage',new.conversation_stage,'last_dm_at',new.last_dm_at),true)
  where l.id in (select id from matching)
    and (select count(*) from matching)=1;
  return new;
end;
$$;
revoke all on function private.prephub_dot_ig_sync_lead_progress() from public, anon, authenticated;

create trigger prephub_dot_ig_sync_lead_progress
after update on public.prephub_dot_ig_agent_thread
for each row when (old.last_dm_at is distinct from new.last_dm_at)
execute function private.prephub_dot_ig_sync_lead_progress();
