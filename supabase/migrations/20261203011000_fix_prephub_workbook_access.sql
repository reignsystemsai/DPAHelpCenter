-- The workbook calls this service-only lookup to check a confirmed email.
-- Let the lookup read auth.users without granting table access to callers.
alter function public.prephub_credit_plan_target(uuid, uuid) security definer;
revoke all on function public.prephub_credit_plan_target(uuid, uuid) from public, anon, authenticated;
grant execute on function public.prephub_credit_plan_target(uuid, uuid) to service_role;
