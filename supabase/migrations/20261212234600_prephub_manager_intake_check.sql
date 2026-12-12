create function public.prephub_manager_intake_check()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_manager() then raise exception 'Manager permission required' using errcode='42501'; end if;
  return public.prephub_intake_business_counts();
end;
$$;
revoke execute on function public.prephub_manager_intake_check() from public,anon,authenticated;
grant execute on function public.prephub_manager_intake_check() to authenticated;
