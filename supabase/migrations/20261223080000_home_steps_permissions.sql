-- Homepage steps (Dec 23, 2026): one optional switch covers calls and texts. Save the exact words the person saw.
-- The switch does not name the AI assistant, so it is never recorded as a yes to AI calls.
create or replace function private.dpa_save_permissions(l public.prephub_leads)
returns void language plpgsql security definer set search_path to '' as $$
declare a jsonb := l.assessment; v jsonb := a->'voice_consent'; s jsonb := a->'sms_consent';
  pg text := coalesce(nullif(a->>'landing_path',''),'/'); booking boolean; oneline boolean;
  steps boolean := coalesce(a->>'form_version'='home-steps-2026-12-23',false);
  shown text := 'Yes, call and text me with updates about my readiness and application status. Message and data rates may apply. Reply STOP to end.';
  ticked boolean := coalesce(v->>'requested'='true',false); texts boolean := coalesce(s->>'opted_in'='true',false);
  ts timestamptz; ph text := right(regexp_replace(l.phone,'\D','','g'),10);
begin
  if v is null or v->>'received_at' is null then return; end if;
  ts := (v->>'received_at')::timestamptz;
  booking := not steps and coalesce(a->>'utm_campaign'='ig-call' and pg in ('/info/','/ig-call/'),false);
  oneline := booking and ts >= case pg when '/info/' then timestamptz '2026-12-20 16:18+00' else timestamptz '2026-12-20 08:34+00' end;
  if not booking then pg := '/'; end if;
  -- AI calls. The booking pages agree by button and Terms link; before Dec 20 11:17 AM ET /info/ had a required checkbox.
  insert into public.dpa_permissions(lead_id,first_name,last_name,phone,email,channel,agreed,how,wording,terms_version,page,agreed_at)
  values(l.id,l.first_name,l.last_name,ph,l.email,'ai_call', not steps and (booking or ticked),
    case when steps then 'not_checked' when ticked then 'checkbox' when not booking then 'not_checked' when oneline then 'terms' else 'checkbox' end,
    case when steps then 'Not asked about AI calls. The form said: ' || shown
      when oneline and not ticked then 'By tapping Book my call, you agree to our Terms.'
      else coalesce(v->>'disclosure_text','I agree to be called by DPA Help Center, including by its AI assistant Daisy, at the number provided.') end,
    case when oneline and not ticked then '2026-12-20' end, pg, ts)
  on conflict do nothing;
  -- Texts are always an optional box. The Terms say so, so the Terms never count as a yes to texts.
  if s is not null then
    insert into public.dpa_permissions(lead_id,first_name,last_name,phone,email,channel,agreed,how,wording,page,agreed_at)
    values(l.id,l.first_name,l.last_name,ph,l.email,'text',texts,case when texts then 'checkbox' else 'not_checked' end,
      case when steps then shown when oneline then 'Yes, text me a reminder so I don''t miss my call. SMS Terms' else coalesce(s->>'disclosure_text','') end,pg,ts) on conflict do nothing;
  end if;
end $$;
