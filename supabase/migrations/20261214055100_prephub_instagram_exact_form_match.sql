create or replace function private.prephub_preserve_instagram_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  prior jsonb := '{}';
  social jsonb;
  verified jsonb;
  matched uuid[];
  prior_contact jsonb;
begin
  if tg_op='UPDATE' then prior:=coalesce(old.assessment,'{}'); end if;
  if coalesce(new.assessment,'{}')->>'owner_test'='true'
    or new.assessment#>>'{test_cohort,is_test}'='true'
    or new.assessment#>>'{manychat,is_test}'='true' then return new; end if;
  social:=coalesce(prior->'manychat','{}')||jsonb_strip_nulls(coalesce(new.assessment->'manychat','{}'));
  verified:=private.prephub_instagram_identity(new.id,social);
  -- A website form can have a fresh lead ID even when both contact details
  -- match an existing Instagram lead. Reuse only a single exact active match.
  if verified is null
      and new.assessment?'website_readiness_submitted_at'
      and nullif(btrim(new.email),'') is not null
      and private.prephub_e164(new.phone) is not null then
    select array_agg(l.id) into matched
    from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    where l.id<>new.id and lower(btrim(l.email))=lower(btrim(new.email))
      and private.prephub_e164(l.phone)=private.prephub_e164(new.phone)
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id);

    if cardinality(matched)=1 then
      select l.assessment->'manychat' into prior_contact from public.prephub_leads l where l.id=matched[1];
      verified:=private.prephub_instagram_identity(matched[1],prior_contact);
    end if;
  end if;
  if verified is null then return new; end if;
  new.assessment:=coalesce(new.assessment,'{}')||jsonb_build_object(
    'manychat',social||verified, 'source','Instagram (ManyChat)');
  if not new.assessment?'website_readiness_submitted_at' and prior?'website_readiness_submitted_at' then
    new.assessment:=new.assessment||jsonb_build_object('website_readiness_submitted_at',prior->'website_readiness_submitted_at');
  end if;
  return new;
end
$$;


create function private.prephub_enqueue_instagram_form_welcome_text()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  number text:=private.prephub_e164(new.phone);
  submitted timestamptz;
begin
  if new.nurture_track is distinct from 'prephub'
    or nullif(new.assessment#>>'{manychat,manychat_contact_id}','') is null
    or not (coalesce(new.assessment,'{}')?'website_readiness_submitted_at') then return new; end if;
  if tg_op='UPDATE' and new.assessment->>'website_readiness_submitted_at'
       is not distinct from old.assessment->>'website_readiness_submitted_at' then return new; end if;
  submitted:=nullif(new.assessment->>'website_readiness_submitted_at','')::timestamptz;
  if submitted is null or submitted<now()-interval '5 minutes' or submitted>now()+interval '1 minute'
    or not exists(select 1 from private.prephub_sms_release r where r.activated_at<=now())
    or not private.prephub_sms_can_send(new.id,number) then return new; end if;
  insert into private.prephub_sms_queue(event_key,lead_id,phone,kind,due_at,expires_at,context)
  values ('nurture:welcome:'||new.id,new.id,number,'welcome',now(),now()+interval '1 day','{}')
  on conflict (event_key) do nothing;
  return new;
end
$$;
revoke all on function private.prephub_enqueue_instagram_form_welcome_text() from public,anon,authenticated;
create trigger z_prephub_enqueue_instagram_form_welcome_text
after insert or update of assessment on public.prephub_leads
for each row execute function private.prephub_enqueue_instagram_form_welcome_text();
