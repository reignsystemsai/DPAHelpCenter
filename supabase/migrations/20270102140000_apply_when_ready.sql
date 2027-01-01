-- The loan application is for people who are 100% ready, in PREPHUB or for another program. Same rule as canApply in _shared/can-apply.ts.
create or replace function private.can_apply(l public.prephub_leads) returns boolean language sql stable set search_path to '' as $$
  select l.nurture_track = 'dpa' or coalesce(l.current_readiness_score, 0) >= 100 or coalesce(l.assessment #>> '{program_match,apply}' = 'true', false) or private.other_program_ready(l)
    or exists (select 1 from public.prephub_applications a where a.lead_id = l.id) $$;
revoke all on function private.can_apply(public.prephub_leads) from public, anon, authenticated;
-- Someone who isn't ready goes to PREPHUB, so they are never marked as having started an application.
do $do$
declare d text := pg_get_functiondef('public.redeem_prephub_application_start(uuid,uuid)'::regprocedure); n text;
begin
  if d ~ 'can_apply' then return; end if;
  n := regexp_replace(d, '(insert into public\.prephub_application_access\(lead_id,user_id\) values\(matched\.id,p_actor\)\s+on conflict \(lead_id\) do nothing;)', 'if private.can_apply(matched) then \1 end if;');
  n := regexp_replace(n, '(insert into public\.lead_operations\(lead_id,app_started\) values\(matched\.id,true\)\s+on conflict \(lead_id\) do update set app_started=true;)', 'if private.can_apply(matched) then \1 end if;');
  if (length(n) - length(replace(n, 'can_apply', ''))) / length('can_apply') <> 2 then raise exception 'Application start changed, review first'; end if;
  execute n;
end $do$;
