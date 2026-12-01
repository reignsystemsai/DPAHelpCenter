create table if not exists private.daisy_test_phone_numbers (
  phone_digits text primary key check (phone_digits ~ '^1[0-9]{10}$')
);
alter table private.daisy_test_phone_numbers enable row level security;
revoke all on private.daisy_test_phone_numbers from public, anon, authenticated;
grant select on private.daisy_test_phone_numbers to service_role;

CREATE OR REPLACE FUNCTION public.daisy_phone_contact_state(p_phone text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with matched as (
  select l.id from public.prephub_leads l where
  (case when length(regexp_replace(l.phone,'[^0-9]','','g'))=10 and l.phone !~ '^\s*\+' then '1'||regexp_replace(l.phone,'[^0-9]','','g') else regexp_replace(l.phone,'[^0-9]','','g') end)=regexp_replace(p_phone,'[^0-9]','','g')
 ), history as (
  select a.* from public.daisy_crm_actions a where a.kind='call' and
  (a.lead_id in (select id from matched) or a.payload->'recipient'->>'phone'=p_phone)
 )
 select jsonb_build_object(
 'blocked',exists(select 1 from matched m join public.prephub_contact_preferences p on p.lead_id=m.id where p.call_paused)
  or exists(select 1 from matched m join public.helux_cases c on c.lead_id=m.id where c.do_not_call)
  or exists(select 1 from history where result->>'stop_calls'='true' or result->>'outcome'='stop'),
 'inactive',exists(select 1 from matched m join public.lead_operations o on o.lead_id=m.id where o.deleted_at is not null or o.archived_at is not null)
  and not (
    exists(select 1 from private.daisy_test_phone_numbers t where t.phone_digits=regexp_replace(p_phone,'[^0-9]','','g'))
    and exists(select 1 from matched m left join public.lead_operations o on o.lead_id=m.id
      where o.deleted_at is null and o.archived_at is null and o.purging_at is null)
  ),
 'active_call',exists(select 1 from history where status in ('executing','submitted')),
 'communications',coalesce((select jsonb_agg(x) from (
  select 'outbound' as direction,'call' as channel,'sent' as status,executed_at as occurred_at from history where executed_at>now()-interval '7 days' and status in ('executing','submitted','completed','needs_review')
  union all
  select direction,channel,status,occurred_at from public.lead_communications where lead_id in (select id from matched) and direction='outbound' and occurred_at>now()-interval '7 days' and provider<>'helux_manager'
 ) x),'[]'::jsonb));
$function$
;
