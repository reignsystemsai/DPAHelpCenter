-- Update only the shared email/SMS contact-delay rules on the current release.
do $release$
declare
  change record;
  definition text;
begin
  for change in select * from (values
    ('public.prephub_engagement_reserve_touch(uuid,text,uuid)', $before_reserve$  if p_channel not in ('email','sms','call') then return false; end if;$before_reserve$, $after_reserve$  if p_channel in ('email','sms') then
    return p_action is not null and exists(
      select 1 from public.prephub_autopilot_snapshot l where l.id=p_lead
        and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    );
  end if;
  if p_channel is distinct from 'call' then return false; end if;$after_reserve$),
    ('public.prephub_sms_claim()', $before_claim$    select distinct on (q.phone) q.id,q.due_at from private.prephub_sms_queue q
    where q.status='queued' and not q.is_test and q.due_at<=now() and q.expires_at>now()
      and (private.sms_transactional(q.kind) or not exists(select 1 from private.prephub_sms_threads t where t.lead_id=q.lead_id and t.pending_since is not null))
      and not exists(select 1 from private.prephub_sms_queue recent where recent.phone=q.phone and not recent.is_test
        and recent.status in ('working','sent','uncertain') and recent.attempted_at>now()-interval '20 hours'
        and not private.sms_transactional(q.kind) and not private.sms_transactional(recent.kind)
        and not(q.kind='dpa_start' and recent.kind='ready'))
    order by q.phone,case when q.kind='ready' then 0 when q.kind='welcome' then 1 else 2 end,q.due_at,q.id$before_claim$, $after_claim$    select q.id,q.due_at from private.prephub_sms_queue q
    where q.status='queued' and not q.is_test and q.due_at<=now() and q.expires_at>now()
      and (private.sms_transactional(q.kind) or not exists(select 1 from private.prephub_sms_threads t where t.lead_id=q.lead_id and t.pending_since is not null))$after_claim$),
    ('public.prephub_audit_sms_spacing(uuid,text,uuid)', $before_spacing$      and not exists(select from private.prephub_sms_queue q where q.phone=p_phone
        and q.id is distinct from p_job and not q.is_test and q.kind<>'owner_forward'
        and (p_job is null and q.status='queued' and q.due_at<=now() or
          q.status in ('sent','working','uncertain') and q.attempted_at>now()-interval '3 days'))
      and (l.created_at+interval '14 days'<=now() or (select count(*) from private.prephub_sms_queue q
        where q.phone=p_phone and q.id is distinct from p_job and not q.is_test and q.kind<>'owner_forward'
          and q.status in ('sent','working','uncertain') and q.attempted_at>now()-interval '14 days')<4));$before_spacing$, $after_spacing$      and (
        select count(*) from private.prephub_sms_queue q
        where q.phone=p_phone and q.id is distinct from p_job and not q.is_test and q.kind<>'owner_forward'
          and q.status in ('sent','uncertain') and q.attempted_at>now()-interval '24 hours'
      ) < 3);$after_spacing$)
  ) as edits(signature, previous_text, replacement_text)
  loop
    definition := pg_get_functiondef(change.signature::regprocedure);
    if (length(definition)-length(replace(definition,change.previous_text,''))) <> length(change.previous_text) then
      raise exception 'Unexpected outreach definition for %', change.signature;
    end if;
    execute replace(definition,change.previous_text,change.replacement_text);
  end loop;
end;
$release$;
