create function private.daisy_owner_test_eligible(p_lead uuid,p_owner uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l
    where l.id=p_lead and l.current_readiness_score=100
      and l.assessment#>>'{test_cohort,expected_score}'='100'
      and private.prephub_e164(l.phone)='+16892828783'
      and private.prephub_owner_cohort_recipient(l.id)
      and private.prephub_owner_test_contact(l.email,l.phone,'call')
      and l.stop_reason is null and not coalesce(l.call_paused,false)
      and not exists(select from public.prephub_phone_suppressions s where s.phone='+16892828783')
      and not exists(select from private.prephub_sms_suppression s where s.phone='+16892828783' and s.stopped)
      and exists(select from public.manager_members m where m.user_id=p_owner and m.active and m.role='owner'));
$$;

create function public.daisy_reserve_owner_test_call(p_session uuid,p_owner uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare fixture record;
begin
  perform pg_advisory_xact_lock(59209407);
  select l.id,l.lead_id,l.first_name,l.nurture_state,s.payload into fixture
    from public.daisy_text_practice_sessions s join public.prephub_leads l on l.id::text=s.payload->>'owner_fixture_id'
    where s.id=p_session and s.owner_id=p_owner and s.mode='outbound' and s.test_only and s.verdict='pass'
      and s.updated_at>now()-interval '2 hours'
      and private.daisy_owner_test_eligible(l.id,p_owner)
      and exists(select from jsonb_array_elements(s.turns) t, jsonb_array_elements_text(coalesce(t->'actions','[]'::jsonb)) a(action)
        where t->>'role'='assistant' and a.action in (
          'would send the personal application link by email to https://www.dpahelpcenter.com/application/',
          'would send the personal application link by sms to https://www.dpahelpcenter.com/application/'));
  if not found then return null; end if;
  if exists(select from public.daisy_crm_actions a
    where a.kind='call' and a.payload->>'owner_test'='true' and a.executed_at>now()-interval '15 minutes'
      and a.status in ('executing','submitted','needs_review')
      and coalesce(a.result->>'call_status','') not in ('completed','no-answer','busy','failed','canceled')) then return null; end if;

  insert into public.daisy_crm_actions(id,created_by,lead_id,kind,status,reason,payload,executed_at)
  values(p_session,p_owner,fixture.id,'call','executing','Owner TestRun100 voice rehearsal',jsonb_build_object(
    'owner_test',true,'test_only',true,'practice_session_id',p_session,'recipient',jsonb_build_object('phone','+16892828783')),now())
  on conflict(id) do nothing;
  if not found then return null; end if;
  return jsonb_build_object('id',p_session,'lead_id',fixture.lead_id,'first_name',fixture.first_name,'state',fixture.nurture_state);
end;
$$;

create function public.daisy_authorize_owner_test_call(p_action uuid,p_phone text)
returns boolean language sql stable security definer set search_path='' as $$
  select p_phone='+16892828783' and exists(select from public.daisy_crm_actions a
    where a.id=p_action and a.kind='call' and a.status='executing' and a.provider_id is null
      and a.executed_at>=statement_timestamp()-interval '45 seconds'
      and a.payload->'owner_test'='true'::jsonb and a.payload->'test_only'='true'::jsonb
      and a.payload->>'practice_session_id'=a.id::text and a.payload#>>'{recipient,phone}'=p_phone
      and private.daisy_owner_test_eligible(a.lead_id,a.created_by));
$$;

revoke all on function private.daisy_owner_test_eligible(uuid,uuid) from public,anon,authenticated;
revoke all on function public.daisy_reserve_owner_test_call(uuid,uuid),public.daisy_authorize_owner_test_call(uuid,text) from public,anon,authenticated;
grant execute on function public.daisy_reserve_owner_test_call(uuid,uuid),public.daisy_authorize_owner_test_call(uuid,text) to service_role;
