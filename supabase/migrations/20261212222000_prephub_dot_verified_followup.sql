-- Queue a dated email for an already verified ordinary contact. The existing
-- dated sender still checks the owner release, consent, date and daily lock.
create function private.prephub_dot_verified_followup()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  verified_lead uuid;
  script uuid;
  event_id text := new.history->-1->>'event_id';
  subject text := new.fields->>'follow_up_subject';
  date_text text := new.fields->>'follow_up_date';
  due_date date;
begin
  if event_id is null or event_id !~ '^[A-Za-z0-9:_-]{1,200}$'
    or not coalesce(pg_catalog.pg_input_is_valid(date_text,'date'),false)
    or subject is null
    or subject !~* '(^|[^a-z])(tax|taxes|credit|job|work|employment|income|debt)([^a-z]|$)'
    or nullif(btrim(new.fields->>'timeline'),'') is null then return new; end if;
  due_date := date_text::date;
  if due_date < (now() at time zone 'America/New_York')::date then return new; end if;

  select l.id into verified_lead
  from private.dot_prephub_links d
  join public.prephub_autopilot_snapshot l on l.id=d.lead_id
  where d.contact_id=new.contact_id and not d.is_test
    and coalesce(l.assessment->>'owner_test','')<>'true'
    and coalesce(l.assessment#>>'{test_cohort,is_test}','')<>'true'
    and nullif(btrim(l.email),'') is not null;
  if verified_lead is null then return new; end if;

  select s.id into script from public.prephub_outreach_scripts s
  join private.prephub_dated_email_release r on r.id
    and r.reviewed_content_digest=encode(sha256(convert_to(s.content::text,'UTF8')),'hex')
  where s.channel='email' and s.script_key='prep_reminder'
  order by s.version desc limit 1;
  if script is null then return new; end if;

  insert into public.prephub_followup_jobs(lead_id,step_key,channel,script_id,due_at,status,reason,evidence)
  values(verified_lead,'dot-follow-up:'||new.contact_id||':'||md5(event_id),'email',script,
    (due_date+time '09:00') at time zone 'America/New_York','pending','Dot timeline check-in',
    jsonb_build_object('source_event_id',event_id,'subject',subject,'contact_id',new.contact_id))
  on conflict(lead_id,step_key) do nothing;
  return new;
end;
$$;
revoke all on function private.prephub_dot_verified_followup() from public,anon,authenticated,service_role;
create trigger prephub_dot_verified_followup
after update of fields on public.prephub_dot_ig_agent_thread
for each row when (new.fields->>'dot_status_test_mode'='false'
  and new.fields->>'dot_follow_up_v118'='true'
  and new.history->-1->>'role'='assistant' and new.history->-1->>'step'='9'
  and (old.history->-1->>'role' is distinct from 'assistant'
    or old.history->-1->>'event_id' is distinct from new.history->-1->>'event_id'))
execute function private.prephub_dot_verified_followup();
