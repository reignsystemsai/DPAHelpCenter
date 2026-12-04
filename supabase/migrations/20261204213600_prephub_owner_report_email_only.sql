create function private.prephub_only_hot_signal_texts()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.channel='sms' and new.purpose in ('summary','health') then return null; end if;
  return new;
end;
$$;
create trigger prephub_only_hot_signal_texts before insert on public.prephub_audit_outbox
for each row execute function private.prephub_only_hot_signal_texts();

update public.prephub_audit_outbox set status='blocked',detail='Doug requested email and Manager delivery for reports'
where status='pending' and channel='sms' and purpose in ('summary','health');

create or replace function public.prephub_half_hour_report(p_slot timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare since timestamptz:=p_slot-interval '30 minutes';
  prior timestamptz;
  activity jsonb;
  lead_contacts jsonb;
  changes jsonb;
  next_push text;
  audit jsonb;
  report jsonb;
  email_message text;
  sms_message text;
  lead_summary text;
  failures_text text;
  changed_text text;
  recent_changes text;
  failed_items text;
  fixes text;
begin
  if p_slot>now() or p_slot<now()-interval '2 hours' then raise exception 'Report slot is outside the active reporting window'; end if;
  if not pg_try_advisory_xact_lock(59209435) then return '{"busy":true}'; end if;
  if exists(select from public.prephub_half_hour_reports h where h.slot_at=p_slot) then return '{"duplicate":true}'; end if;

  perform public.prephub_audit_enqueue_steps();
  perform public.prephub_engagement_first_touch();
  audit:=public.prephub_run_audit('light');

  select coalesce(max(slot_at),current_date::timestamptz) into prior from public.prephub_half_hour_reports;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.priority),'[]'::jsonb) into changes
    from public.prephub_build_progress p where p.changed_at>prior;
  select item into next_push from public.prephub_build_progress
    where status in ('In progress','Next') order by priority limit 1;

  select coalesce(jsonb_agg(to_jsonb(lead) order by lead.score desc,lead.name),'[]'::jsonb) into lead_contacts
  from (
    select trim(concat_ws(' ',a.first_name,a.last_name)) name,a.score,a.stall,private.prephub_e164(l.phone) phone
    from public.prephub_audit_leads a join public.prephub_leads l on l.id=a.lead_id
    where a.audited_at=(select max(audited_at) from public.prephub_audit_leads) and a.needs_doug
    order by a.score desc,a.last_name limit 12
  ) lead;
  select coalesce(string_agg((d->>'name')||coalesce(' '||(d->>'phone'),'')||' · '||(d->>'stall'),E'\n'),'None')
    into lead_summary from jsonb_array_elements(lead_contacts) d;

  select jsonb_build_object(
    'email_sent',count(*) filter(where channel='email' and direction='outbound' and provider_message_id is not null),
    'email_delivered',count(*) filter(where channel='email' and direction='outbound' and status in ('delivered','opened','clicked')),
    'opened',count(*) filter(where channel='email' and direction='outbound' and (status='opened' or metadata->>'resend_open_seen'='true')),
    'clicked',count(*) filter(where channel='email' and direction='outbound' and status='clicked'),
    'texts',count(*) filter(where channel='sms' and direction='outbound' and provider_message_id is not null and template_key not like '%owner_forward%'),
    'replies',count(*) filter(where direction='inbound' and channel in ('email','sms') and coalesce(metadata->>'keyword','MESSAGE')='MESSAGE'),
    'failed',count(*) filter(where direction='outbound' and status='failed' and channel in ('email','sms')))
  into activity from public.lead_communications where occurred_at>=since and occurred_at<p_slot and metadata->>'test' is distinct from 'true';
  activity:=activity||jsonb_build_object(
    'opened',coalesce((activity->>'opened')::int,0)
      +(select count(*) from private.prephub_email_activity a join public.lead_communications c
        on c.provider_message_id=a.provider_message_id and c.channel='email'
        where a.opened_at>=since and a.opened_at<p_slot and c.metadata->>'test' is distinct from 'true'
          and not (c.occurred_at>=since and c.occurred_at<p_slot and (c.status='opened' or coalesce(c.metadata->>'resend_open_seen'='true',false)))),
    'clicked',coalesce((activity->>'clicked')::int,0)
      +(select count(*) from private.prephub_email_activity a join public.lead_communications c
        on c.provider_message_id=a.provider_message_id and c.channel='email'
        where a.clicked_at>=since and a.clicked_at<p_slot and c.metadata->>'test' is distinct from 'true'
          and not (c.occurred_at>=since and c.occurred_at<p_slot and c.status='clicked')));
  activity:=activity||jsonb_build_object(
    'logged_in',(select count(distinct lead_id) from public.prephub_page_presence where seen_at>=since and seen_at<p_slot),
    'moved_up',(select count(distinct lead_id) from public.prephub_funnel_milestones where reached_at>=since and reached_at<p_slot),
    'calls',(select count(*) from public.daisy_crm_actions where kind='call' and executed_at>=since and executed_at<p_slot and provider_id is not null),
    'answered',(select count(*) from public.daisy_crm_actions where kind='call' and executed_at>=since and executed_at<p_slot
      and provider_id is not null and result->>'outcome' in ('interested','callback','completed','stop')),
    'ig_sends',0,
    'ig_feed_available',false,
    'manychat_intake',(select count(*) from private.manychat_requests where not is_test and received_at>=since and received_at<p_slot and http_status<400),
    'audit_receipt_failures',(select count(*) from public.prephub_audit_outbox where status='needs_review' and created_at>=since and created_at<p_slot),
    'applied_fixes',(select count(*) from public.prephub_engagement_proposals where status in ('applied','verified') and last_seen_at>=since and last_seen_at<p_slot),
    'leads_checked',audit->'leads_checked');
  report:=activity||jsonb_build_object(
    'needs_doug_ok',jsonb_build_array(
      jsonb_build_object('item','Real-lead email sequences','options','Reconfirm email-only release for eligible real leads, or keep sequences off. Daisy stays off either way.'),
      jsonb_build_object('item','Resend native tracking','options','Reconnect Resend dashboard to enable both switches, or keep the first-party tracking already deployed.'),
      jsonb_build_object('item','Meta Ads connection','options','Add the ad account ID, API version and a read-only ads_read token, or keep paid costs unavailable.'),
      jsonb_build_object('item','Instagram engagement integration','options','Connect the ManyChat inbox event feed, or keep verified lead intake only.')),
    'build_scheduler','Supabase runs the audit and approved fixes every 30 minutes. ChatGPT scheduled tasks cannot start a new coding run every 30 minutes; unfinished implementation does not advance automatically.',
    'audited_at',now(),'slot',p_slot,'open_and_click_scope','First-party observations in the interval plus native events on emails sent in the interval; disabled native tracking contributes no opens or clicks.');

  insert into public.prephub_half_hour_reports(slot_at,metrics,need_doug,changes,next_push)
  values(p_slot,report,lead_contacts,changes,next_push);

  failures_text:='Delivery failures '||(activity->>'failed')||', missing provider receipts '||(activity->>'audit_receipt_failures')||
     ', automatic fixes recorded '||(activity->>'applied_fixes')||'.';
  select coalesce(string_agg((c->>'item')||' · '||(c->>'status')||': '||(c->>'detail'),E'\n'),'None recorded')
    into recent_changes from jsonb_array_elements(changes) c;
  select coalesce(string_agg(q.channel||' · '||q.purpose||': '||q.detail,E'\n'),'None recorded')
    into failed_items from (select channel,purpose,coalesce(detail,'Provider receipt missing') detail
      from public.prephub_audit_outbox where status='needs_review' and created_at>=since and created_at<p_slot
      order by created_at desc limit 8) q;
  select coalesce(string_agg(category||': '||problem,E'\n'),'None recorded')
    into fixes from public.prephub_engagement_proposals where status in ('applied','verified') and last_seen_at>=since and last_seen_at<p_slot;
  sms_message:='PREPHUB ' ||to_char(p_slot at time zone 'America/New_York','FMHH12:MI AM')||' ET. '||
    'Email '||(activity->>'email_sent')||' sent/'||(activity->>'email_delivered')||' delivered, '||
    (activity->>'opened')||' open/'||(activity->>'clicked')||' click. '||
    (activity->>'replies')||' replies, '||(activity->>'logged_in')||' logins, '||(activity->>'moved_up')||' moved, '||
    (activity->>'calls')||' calls, '||(activity->>'texts')||' texts, '||(activity->>'ig_sends')||' IG.'||E'\n'||
    failures_text||E'\nNeed Doug: '||left(lead_summary,245)||E'\nBuild next: '||coalesce(next_push,'Review Self-Audit');
  select coalesce(string_agg(p.area||' · '||p.item||' · '||p.status||': '||p.detail,E'\n' order by p.priority),'')
    into changed_text from public.prephub_build_progress p;
  email_message:=sms_message||E'\n\nLead activity: '||(activity->>'leads_checked')||' checked. '||
    (activity->>'answered')||' Daisy calls answered. '||(activity->>'manychat_intake')||' ManyChat intake events.'||
    E'\n\nNeed Doug\n'||lead_summary||E'\n\nDelivery issues\n'||failed_items||E'\n\nAutomatic fixes applied\n'||fixes||
    E'\n\nChanges since last report\n'||recent_changes||E'\n\nBuild Progress\n'||changed_text||
    E'\n\nNeeds Doug''s OK\n'||
    'Email sequences: reconfirm email-only release for eligible real leads, or keep sequences off. Daisy stays off either way.'||E'\n'||
    'Resend: reconnect to turn on native open/click tracking, or use the first-party tracking already deployed.'||E'\n'||
    'Meta Ads: configure an ads_read token, ad account ID and API version, or keep paid costs unavailable.'||E'\n'||
    'ManyChat: connect verified inbox activity, or keep lead intake only.'||
    E'\n\nBuild scheduling\n'||(report->>'build_scheduler');
  insert into public.prephub_audit_outbox(event_key,channel,purpose,subject,content)
  values('half-hour:'||p_slot,'email','summary','PREPHUB 30-minute results and build progress',email_message)
  on conflict(event_key,channel) do nothing;
  return report;
end;
$$;
revoke all on function public.prephub_half_hour_report(timestamptz) from public,anon,authenticated;
grant execute on function public.prephub_half_hour_report(timestamptz) to service_role;
