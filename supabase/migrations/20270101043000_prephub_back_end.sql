-- The owner can work in any client's PREPHUB from the back end: see their funds, send their file, take a report off. Same checks as the person they're buying with, plus the owner.
create or replace function private.prephub_works_on(p_lead uuid) returns boolean
language sql stable security definer set search_path to '' as $$
 select exists(select 1 from public.prephub_shares s where s.lead_id=p_lead and s.member_id=(select auth.uid()) and s.role='co' and s.status='on')
  or exists(select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner') $$;
revoke all on function private.prephub_works_on(uuid) from public, anon, authenticated;
-- Opening a client's document from the Manager. Read only, owner only. Turned on by hand Dec 31, 2026; kept here so the release history has it.
drop policy if exists "Owner reads PrepHub documents" on storage.objects;
create policy "Owner reads PrepHub documents" on storage.objects for select to authenticated
 using (bucket_id='prephub-documents' and exists(select 1 from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner'));
