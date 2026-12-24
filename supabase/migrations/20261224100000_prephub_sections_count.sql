-- PREPHUB saves each section's result in the client's workbook, but nothing ever marked the matching preparation task done,
-- so a client who finished every section stayed under 100% and never moved to DPA Ready.
-- When a client completes a section themselves, its task is now completed; the existing triggers raise the score and move the track.
create or replace function private.prephub_sections_count()
returns trigger language plpgsql security definer set search_path to '' as $$
declare r jsonb := new.content#>'{credit_inputs,prepHubReadiness}';
begin
  if r is null or (tg_op = 'UPDATE' and r is not distinct from old.content#>'{credit_inputs,prepHubReadiness}') then return new; end if;
  update public.preparation_tasks t set completed = true, completed_at = now()
  from (values ('credit', 'credit'), ('dti', 'income'), ('job', 'employment'), ('taxes', 'taxes')) k(task, section)
  where t.lead_id = new.lead_id and t.task_key = k.task and not t.completed
    and r#>>array['sections', k.section] = '25' and r#>>array['assessed', k.section] = 'true';
  return new;
exception when others then
  raise warning 'PREPHUB section not counted for %: %', new.lead_id, sqlerrm; -- never block the client's save
  return new;
end $$;
revoke all on function private.prephub_sections_count() from public, anon, authenticated;
drop trigger if exists prephub_sections_count on public.prephub_credit_workbooks;
create trigger prephub_sections_count after insert or update of content on public.prephub_credit_workbooks
  for each row execute function private.prephub_sections_count();
