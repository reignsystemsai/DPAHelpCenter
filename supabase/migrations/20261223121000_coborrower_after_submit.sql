-- A co-borrower with their own link can finish even after the main application is submitted.
create or replace function public.save_prephub_coborrower(invite uuid, actor uuid, expected_revision integer, ciphertext text, submit_application boolean)
returns table(revision integer, submitted_at timestamptz) language plpgsql security definer set search_path to '' as $$
declare entry public.prephub_application_coborrowers%rowtype;
begin
  select c.* into entry from public.prephub_application_coborrowers c
  join auth.users u on u.id = actor and u.email_confirmed_at is not null and lower(u.email) = c.recipient
  where c.token = invite and (c.user_id is null or c.user_id = actor)
  for update of c;
  if not found or exists (
    select 1 from public.prephub_applications a where a.lead_id = entry.lead_id and a.user_id = actor
  ) then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;
  if entry.submitted_at is not null then
    if not submit_application then raise exception 'Details already submitted' using errcode = '40001'; end if;
    return query select entry.revision, entry.submitted_at;
    return;
  end if;
  if entry.revision <> expected_revision then raise exception 'Details changed' using errcode = '40001'; end if;
  update public.prephub_application_coborrowers c
  set user_id = actor, encrypted_payload = ciphertext, revision = c.revision + 1,
      submitted_at = case when submit_application then now() end
  where c.token = invite returning c.* into entry;
  insert into public.prephub_application_audit(lead_id,actor_id,event)
  values (entry.lead_id,actor,case when submit_application then 'submitted' else 'saved' end);
  return query select entry.revision, entry.submitted_at;
end;
$$;
