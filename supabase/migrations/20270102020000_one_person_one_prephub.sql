-- One person, one PREPHUB. The same name and phone with a different email is someone who already has one.
-- opened: they have signed in or added something. Until then the first email was never proved, so the new one can take its place.
-- Gives back only a hidden version of the email on file (h•••@gmail.com), so nobody learns or reaches an account from a name and a phone number.
create or replace function public.prephub_same_person(p_email text, p_phone text, p_first text, p_last text)
returns jsonb language sql stable security definer set search_path to '' as $$
  with me as (
    select lower(btrim(p_email)) as email, right(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),10) as phone,
      regexp_replace(split_part(lower(btrim(coalesce(p_first,''))),' ',1),'[^[:alnum:]]','','g') as first,
      regexp_replace(lower(coalesce(p_last,'')),'[^[:alnum:]]','','g') as last
  ), mine as (
    select l.id, l.lead_id, l.email, l.user_id, l.created_at,
      (l.user_id is not null or exists (select from public.prephub_documents d where d.lead_id = l.id)
        or exists (select from public.prephub_credit_reports c where c.lead_id = l.id)
        or exists (select from public.prephub_applications a where a.lead_id = l.id)) as opened, lower(btrim(l.email)) = me.email as same_email
    from me join public.prephub_leads l
      on right(regexp_replace(coalesce(l.phone,''),'[^0-9]','','g'),10) = me.phone
    left join public.lead_operations o on o.lead_id = l.id
    where length(me.phone) = 10 and me.first <> '' and me.last <> ''
      and regexp_replace(split_part(lower(btrim(coalesce(l.first_name,''))),' ',1),'[^[:alnum:]]','','g') = me.first
      and regexp_replace(lower(coalesce(l.last_name,'')),'[^[:alnum:]]','','g') = me.last
      and coalesce(l.email,'') like '%_@_%'
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      -- The owner's own test sign-ups share his phone on purpose.
      and me.email not like 'drtglobal%' and lower(l.email) not like 'drtglobal%'
  )
  select case when exists (select from mine where same_email) then null
    else (select jsonb_build_object('id', id, 'opened', opened, 'hint', left(btrim(email),1) || '•••@' || split_part(btrim(email),'@',2))
      from mine order by opened desc, (user_id is not null) desc,
        (select count(*) from public.prephub_documents d where d.lead_id = mine.id and d.state = 'saved') desc, created_at limit 1) end;
$$;
revoke all on function public.prephub_same_person(text,text,text,text) from public, anon, authenticated;
grant execute on function public.prephub_same_person(text,text,text,text) to service_role;

-- Signing in to the application with a new email: use the plan they never opened instead of making a second one.
do $do$
declare d text; n text;
begin
  select pg_get_functiondef('public.redeem_prephub_application_start(uuid,uuid)'::regprocedure) into d;
  n := replace(d, $a$    insert into public.prephub_leads(lead_id,user_id,email,first_name,last_name,phone,claimed_at,assessment)$a$,
$b$    update public.prephub_leads l set email=account_email,user_id=p_actor,claimed_at=now(),
      assessment=coalesce(l.assessment,'{}'::jsonb)||jsonb_build_object('earlier_emails',coalesce(l.assessment->'earlier_emails','[]'::jsonb)||to_jsonb(l.email))
    from (select public.prephub_same_person(account_email,pending.details->>'phone',pending.details->>'firstName',pending.details->>'lastName') as k) s
    where l.id=(s.k->>'id')::uuid and not (s.k->>'opened')::boolean returning l.* into matched;
    if matched.id is not null then update public.preparation_tasks set user_id=p_actor where lead_id=matched.id and user_id is null;
    else
    insert into public.prephub_leads(lead_id,user_id,email,first_name,last_name,phone,claimed_at,assessment)$b$);
  n := replace(n, $a$      jsonb_build_object('source','dpa_application','state',pending.details->>'state'))
    returning * into matched;$a$, $b$      jsonb_build_object('source','dpa_application','state',pending.details->>'state'))
    returning * into matched;
    end if;$b$);
  if (length(n)-length(replace(n,'end if;',''))) <= (length(d)-length(replace(d,'end if;',''))) or n not like '%earlier_emails%' then raise exception 'application start changed; review first'; end if;
  execute n;
end $do$;
