create function private.prephub_instagram_identity(p_lead uuid, p_contacts jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  with candidates as (
    select p_contacts->>'manychat_contact_id' contact, p_contacts->>'ig_user_id' ig_id,
      p_contacts->>'ig_username' handle
    where p_contacts->>'is_test' is distinct from 'true'
    union all
    select contact_id::text, null, null from private.dot_prephub_links
    where lead_id=p_lead and not is_test
    union all
    select contact_id::text, ig_user_id, ig_username from public.ig_dm_conversations
    where not is_test and (lead_id=p_lead or contact_id::text=p_contacts->>'manychat_contact_id')
  )
  select case when count(distinct nullif(contact,''))=1 and count(distinct nullif(ig_id,''))<=1
    then jsonb_strip_nulls(jsonb_build_object('manychat_contact_id',max(nullif(contact,'')),
      'ig_user_id',max(nullif(ig_id,'')),
      'ig_username',case when count(distinct nullif(handle,''))=1 then max(nullif(handle,'')) end))
    end
  from candidates
$$;

create function private.prephub_preserve_instagram_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  prior jsonb := '{}';
  social jsonb;
  verified jsonb;
begin
  if tg_op='UPDATE' then prior:=coalesce(old.assessment,'{}'); end if;
  if coalesce(new.assessment,'{}')->>'owner_test'='true'
    or new.assessment#>>'{test_cohort,is_test}'='true'
    or new.assessment#>>'{manychat,is_test}'='true' then return new; end if;
  social:=coalesce(prior->'manychat','{}')||jsonb_strip_nulls(coalesce(new.assessment->'manychat','{}'));
  verified:=private.prephub_instagram_identity(new.id,social);
  if verified is null then return new; end if;
  new.assessment:=coalesce(new.assessment,'{}')||jsonb_build_object(
    'manychat',social||verified, 'source','Instagram (ManyChat)');
  if not new.assessment?'website_readiness_submitted_at' and prior?'website_readiness_submitted_at' then
    new.assessment:=new.assessment||jsonb_build_object('website_readiness_submitted_at',prior->'website_readiness_submitted_at');
  end if;
  return new;
end
$$;

create trigger prephub_preserve_instagram_identity before insert or update of assessment on public.prephub_leads
for each row execute function private.prephub_preserve_instagram_identity();

create or replace function private.prephub_lead_source(p_assessment jsonb)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_assessment#>>'{manychat,manychat_contact_id}' is not null
      and p_assessment#>>'{manychat,is_test}' is distinct from 'true' then 'Instagram'
    when nullif(btrim(p_assessment->>'gclid'), '') is not null
      or lower(btrim(p_assessment->>'utm_source')) = 'google' then 'Google'
    when lower(btrim(p_assessment->>'utm_source')) = 'instagram'
      or p_assessment->>'source' in ('Instagram (website)', 'Instagram (ManyChat)', 'Instagram · PREPHUB Live') then 'Instagram'
    else 'Shared / Direct'
  end
$$;

revoke all on function private.prephub_instagram_identity(uuid,jsonb),
  private.prephub_preserve_instagram_identity() from public, anon, authenticated;

-- Enrich only known, active, non-test links. Historical intakes get no send marker.
update public.prephub_leads l
set assessment=coalesce(l.assessment,'{}')||jsonb_build_object(
  'source','Instagram (ManyChat)',
  'manychat',coalesce(l.assessment->'manychat','{}')||matched.identity)
from (
  select a.id,private.prephub_instagram_identity(a.id,a.assessment->'manychat') as identity
  from public.prephub_leads a
  left join public.lead_operations o on o.lead_id=a.id
  where not private.prephub_report_cohort(a.id)
    and o.archived_at is null and o.deleted_at is null and o.purging_at is null
) matched
where l.id=matched.id and matched.identity is not null
  and (l.assessment->>'source' is distinct from 'Instagram (ManyChat)'
    or not coalesce(l.assessment->'manychat','{}') @> matched.identity);
