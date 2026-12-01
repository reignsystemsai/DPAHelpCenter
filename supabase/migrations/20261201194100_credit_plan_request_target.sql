create or replace function public.prephub_credit_plan_target(p_profile uuid,p_user uuid)
returns uuid language sql stable set search_path='' as $$
  select candidate.id
  from public.prephub_leads source
  join auth.users account on account.id=source.user_id
    and account.email_confirmed_at is not null and lower(account.email)=lower(source.email)
  left join public.lead_operations source_op on source_op.lead_id=source.id
  join public.prephub_leads candidate on lower(candidate.email)=lower(source.email)
    and (candidate.user_id is null or candidate.user_id=p_user)
  left join public.lead_operations candidate_op on candidate_op.lead_id=candidate.id
  where source.id=p_profile and source.user_id=p_user
    and candidate_op.archived_at is null and candidate_op.deleted_at is null and candidate_op.purging_at is null
  order by (candidate.id=source.id and source_op.archived_at is null and source_op.deleted_at is null) desc,
    candidate.created_at desc, candidate.id
  limit 1;
$$;

revoke all on function public.prephub_credit_plan_target(uuid,uuid) from public, anon, authenticated;
grant execute on function public.prephub_credit_plan_target(uuid,uuid) to service_role;
