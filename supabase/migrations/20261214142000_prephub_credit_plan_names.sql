CREATE OR REPLACE FUNCTION public.instagram_dm_request_credit_plan(p_contact text, p_pilot boolean, p_name text, p_handle text, p_plan text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_leads uuid[];
  v_lead uuid;
  v_current jsonb;
  v_title text;
  v_price integer;
begin
  if p_contact is null or p_contact !~ '^[0-9]{1,16}$' or p_pilot is null
     or p_pilot is distinct from coalesce(p_contact=public.instagram_dm_pilot_contact(),false)
     or p_name is null or char_length(btrim(p_name)) not between 1 and 120
     or p_handle is null or p_handle !~ '^[a-z0-9._]{1,30}$' then
    return 'invalid_request';
  end if;
  select title, price into v_title, v_price
  from (values ('self','Instant Credit Prep Plan',4997), ('review','Credit Review + Plan',9700),
    ('full','First-Time Homebuyer Credit Pathway',24900),
    ('sweep','Credit Sweep + Tradeline Assessment',69900)) as plan(key,title,price)
  where key=p_plan;
  if not found then return 'invalid_plan'; end if;

  select array_agg(l.id) into v_leads
  from public.prephub_leads l join public.lead_operations o on o.lead_id=l.id
  where o.archived_at is null and o.deleted_at is null and o.purging_at is null
  and (l.lead_id like 'DPA-MC-TEST-%'
    or coalesce(l.assessment#>>'{manychat,is_test}'='true',false)
    or coalesce(l.assessment#>>'{test_cohort,is_test}'='true',false)
    or coalesce(l.assessment->>'owner_test'='true',false))=p_pilot
  and (
    (l.assessment#>>'{manychat,manychat_contact_id}'=p_contact
      and lower(trim(leading '@' from l.assessment#>>'{manychat,ig_username}'))=p_handle)
    or exists (select 1 from private.dot_prephub_links linked
      join public.ig_dm_conversations thread on thread.contact_id=linked.contact_id and thread.is_test=linked.is_test
      where linked.contact_id=p_contact and linked.is_test=p_pilot and linked.lead_id=l.id
        and thread.lead_id=l.id and thread.match_status='linked' and lower(thread.ig_username)=p_handle)
  );
  if coalesce(cardinality(v_leads),0) <> 1 then return 'no_unique_linked_lead'; end if;
  v_lead:=v_leads[1];

  select credit_plan_request into v_current from public.prephub_leads where id=v_lead for update;
  if not found then return 'no_unique_linked_lead'; end if;
  perform 1 from public.lead_operations where lead_id=v_lead
    and archived_at is null and deleted_at is null and purging_at is null for update;
  if not found then return 'no_unique_linked_lead'; end if;
  if v_current->>'plan_key'=p_plan and v_current->>'status'='follow_up_needed' then return 'already_requested'; end if;
  if coalesce(v_current->>'payment_status','not_collected') <> 'not_collected' then return 'plan_already_in_progress'; end if;

  update public.prephub_leads set credit_plan_request=jsonb_build_object(
    'plan_key',p_plan,'title',v_title,'price_cents',v_price,
    'payment_type','one_time','payment_status','not_collected','status','follow_up_needed',
    'call_type','human_closing_call','requested_at',clock_timestamp(),
    'source','instagram_manychat','contact_id',p_contact,'name',btrim(p_name),'ig_handle',p_handle
  ) where id=v_lead;
  return 'saved';
end;
$function$;

update public.prephub_credit_journey_templates
set body = replace(replace(body,'Instant Prep Plan','Instant Credit Prep Plan'),'Agent Review + Plan','Credit Review + Plan'),
    no_video_body = replace(replace(no_video_body,'Instant Prep Plan','Instant Credit Prep Plan'),'Agent Review + Plan','Credit Review + Plan'),
    subject = replace(replace(subject,'Instant Prep Plan','Instant Credit Prep Plan'),'Agent Review + Plan','Credit Review + Plan'),
    no_video_subject = replace(replace(no_video_subject,'Instant Prep Plan','Instant Credit Prep Plan'),'Agent Review + Plan','Credit Review + Plan'),
    preview = replace(replace(preview,'Instant Prep Plan','Instant Credit Prep Plan'),'Agent Review + Plan','Credit Review + Plan'),
    no_video_preview = replace(replace(no_video_preview,'Instant Prep Plan','Instant Credit Prep Plan'),'Agent Review + Plan','Credit Review + Plan'),
    label = replace(replace(label,'Instant Prep Plan','Instant Credit Prep Plan'),'Agent Review + Plan','Credit Review + Plan'),
    buttons = replace(replace(buttons::text,'Instant Prep Plan','Instant Credit Prep Plan'),'Agent Review + Plan','Credit Review + Plan')::jsonb,
    branches = replace(replace(branches::text,'Instant Prep Plan','Instant Credit Prep Plan'),'Agent Review + Plan','Credit Review + Plan')::jsonb
where body like any(array['%Instant Prep Plan%','%Agent Review + Plan%'])
   or no_video_body like any(array['%Instant Prep Plan%','%Agent Review + Plan%'])
   or subject like any(array['%Instant Prep Plan%','%Agent Review + Plan%'])
   or no_video_subject like any(array['%Instant Prep Plan%','%Agent Review + Plan%'])
   or preview like any(array['%Instant Prep Plan%','%Agent Review + Plan%'])
   or no_video_preview like any(array['%Instant Prep Plan%','%Agent Review + Plan%'])
   or label like any(array['%Instant Prep Plan%','%Agent Review + Plan%'])
   or buttons::text like any(array['%Instant Prep Plan%','%Agent Review + Plan%'])
   or branches::text like any(array['%Instant Prep Plan%','%Agent Review + Plan%']);

update public.prephub_leads
set credit_plan_request = jsonb_set(credit_plan_request, '{title}',
  to_jsonb(case credit_plan_request->>'title'
    when 'Instant Prep Plan' then 'Instant Credit Prep Plan'::text
    when 'Agent Review + Plan' then 'Credit Review + Plan'::text end))
where credit_plan_request->>'title' in ('Instant Prep Plan', 'Agent Review + Plan');
