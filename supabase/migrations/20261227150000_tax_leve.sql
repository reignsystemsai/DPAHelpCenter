-- TaxLeve (Dec 26 2026). Everyone in PREPHUB whose last two years of taxes are not filed, plus anyone who taps for tax help.
-- Worked by the tax professional. They see a name, phone, email and city. Never credit scores or income.
create table private.tl_clients (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade, ws_lead_id uuid not null,
  talked_at timestamptz, started_at timestamptz, created_at timestamptz not null default now());
alter table private.tl_clients enable row level security;
revoke all on private.tl_clients from public, anon, authenticated;

create function private.tl_ws() returns uuid language sql stable security definer set search_path to '' as $$
  select id from public.ws_workspaces where industry = 'tax' and department = 'Tax Leve' and status = 'active' order by created_at limit 1 $$;

create function private.tl_sync() returns int language plpgsql security definer set search_path to '' as $$
declare ws uuid := private.tl_ws(); l record; card uuid; n int := 0;
begin
  if ws is null then return 0; end if;
  perform pg_advisory_xact_lock(7302027);
  for l in select p.* from public.prephub_leads p
    where (lower(coalesce(p.assessment->>'tax_returns_2yrs', '')) in ('no', 'false') or exists (select 1 from private.tax_help_requests r where r.lead_id = p.id))
      and not public.ws_is_test_lead(p.lead_id, p.email, p.assessment) and not private.prephub_report_cohort(p.id)
      and not exists (select 1 from public.lead_operations o where o.lead_id = p.id and (o.deleted_at is not null or o.purging_at is not null))
      and not exists (select 1 from private.tl_clients c where c.lead_id = p.id) loop
    insert into public.ws_leads (workspace_id, first_name, last_name, phone, email, state, city, section, sms_consent, call_consent, last_activity_at, created_at)
      values (ws, l.first_name, l.last_name, l.phone, l.email,
        case when left(l.zip, 3) ~ '^\d{3}$' and left(l.zip, 3)::int between 300 and 319 then 'GA' else 'FL' end,
        coalesce(public.ws_lead_metro(l.zip), initcap(nullif(btrim(l.city), '')), 'Other'), 'ready',
        coalesce((l.assessment->'sms_consent'->>'opted_in')::boolean, false), false, now(), l.created_at) returning id into card;
    insert into private.tl_clients (lead_id, ws_lead_id) values (l.id, card);
    n := n + 1;
  end loop;
  return n;
end $$;

-- What the TaxLeve page reads and saves.
create function public.tl_api(p_token text, p_action text default 'list', p_lead uuid default null, p_arg text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare ws uuid; tax uuid := private.tl_ws(); c private.tl_clients; nm text; done boolean;
begin
  select s.workspace_id into ws from public.ws_sessions s where s.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') and s.expires_at > now();
  if ws is null then raise exception 'Not logged in.' using errcode = '28000'; end if;
  if tax is null or ws <> tax then raise exception 'Not a TaxLeve account.' using errcode = '42501'; end if;
  select owner_name into nm from public.ws_workspaces where id = tax;
  if p_action = 'list' then perform private.tl_sync();
  else
    select * into c from private.tl_clients where ws_lead_id = p_lead for update;
    if c.lead_id is null then raise exception 'Client not found.'; end if;
    if p_action = 'point' and p_arg = 'T' then update private.tl_clients set talked_at = case when talked_at is null then now() end where lead_id = c.lead_id;
    elsif p_action = 'point' and p_arg = 'W' then update private.tl_clients set started_at = case when started_at is null then now() end where lead_id = c.lead_id;
    elsif p_action = 'point' and p_arg = 'F' then
      done := exists (select 1 from public.ft_fixes f where f.lead_id = c.lead_id and f.kind = 'tax' and f.undone_at is null);
      perform private.ft_tax(c.lead_id, nm, not done);
    elsif p_action = 'email' then update public.ws_leads set out_emails = coalesce(out_emails, 0) + 1, last_activity_at = now() where id = p_lead;
    else raise exception 'Unknown action.'; end if;
  end if;
  return jsonb_build_object('name', nm, 'clients', coalesce((select jsonb_agg(jsonb_build_object(
      'id', w.id, 'n', btrim(concat_ws(' ', w.first_name, w.last_name)), 'ph', w.phone, 'em', w.email, 'city', coalesce(w.city, 'Other'), 'st', w.state,
      'day', to_char(l.created_at at time zone 'America/New_York', 'YYYY-MM-DD'), 'asked', r.requested_at,
      'T', k.talked_at is not null, 'W', k.started_at is not null, 'F', f.lead_id is not null,
      'k', jsonb_build_object('Call', coalesce(w.out_calls, 0), 'Text', coalesce(w.out_texts, 0), 'Email', coalesce(w.out_emails, 0)))
      order by r.requested_at desc nulls last, l.created_at desc)
    from private.tl_clients k join public.ws_leads w on w.id = k.ws_lead_id join public.prephub_leads l on l.id = k.lead_id
      left join private.tax_help_requests r on r.lead_id = k.lead_id
      left join public.ft_fixes f on f.lead_id = k.lead_id and f.kind = 'tax' and f.undone_at is null
    where not exists (select 1 from public.lead_operations o where o.lead_id = k.lead_id and o.deleted_at is not null)), '[]'::jsonb));
end $$;
revoke all on function private.tl_ws(), private.tl_sync() from public, anon, authenticated;
revoke all on function public.tl_api(text, text, uuid, text) from public;
grant execute on function public.tl_api(text, text, uuid, text) to anon, authenticated, service_role;

do $do$
declare rl uuid; cr uuid; tx uuid; d text; o text; me record;
begin
  -- The switch knows TaxLeve. A shared access code still never leaves its own section, but the owner's own login can come and go.
  d := pg_get_functiondef('public.ws_sections(text,uuid)'::regprocedure); o := d;
  d := replace(d, $a$when w.industry = 'mortgage' then '/mortgageleve/'$a$, $b$when w.industry = 'mortgage' then '/mortgageleve/' when w.industry = 'tax' then '/taxleve/'$b$);
  d := replace(d, $a$select access_code_hash is not null into coded from public.ws_workspaces where id = s.workspace_id;$a$,
    $b$select access_code_hash is not null and s.email = (select x.email from public.ws_members x where x.workspace_id = s.workspace_id order by x.created_at limit 1)
    into coded from public.ws_workspaces where id = s.workspace_id;$b$);
  if position('/taxleve/' in d) = 0 or position('order by x.created_at' in d) = 0 then raise exception 'ws_sections changed, stop'; end if;
  execute d;

  select id into strict rl from public.ws_workspaces where industry = 'real estate' and name like '%RealtorLeve pilot%';
  select id into strict cr from public.ws_workspaces where name = 'Bobby (CreditLeve pilot)';
  select email, created_at into strict me from public.ws_members where workspace_id = rl order by created_at limit 1;
  insert into public.ws_workspaces (name, company, owner_name, industry, department, ready_label, timezone, state, city, status, plan_status, billing_status, has_calendar, trial_days, trial_ends_at, trial_reminded_at, lead_package)
    select 'TaxLeve pilot', 'DPA Help Center', (select name from private.tax_partner limit 1), 'tax', 'Tax Leve', 'Filed', timezone, 'FL', 'All cities', 'active', 'trial', 'trialing', true, 30, now() + interval '30 days', now(), 0
    from public.ws_workspaces where id = rl returning id into tx;
  insert into public.ws_members (workspace_id, email, role, created_at) values (tx, me.email, 'owner', me.created_at), (cr, me.email, 'owner', me.created_at) on conflict do nothing;
  insert into public.ws_booking_settings (workspace_id, notify_phone, setup_done_at) select tx, right(regexp_replace(phone, '\D', '', 'g'), 10), now() from private.tax_partner limit 1;
  insert into public.ws_pipeline_steps (workspace_id, stage, position, label) values (tx, 'engaged', 1, 'Picked up');
  perform private.tl_sync();
end $do$;
