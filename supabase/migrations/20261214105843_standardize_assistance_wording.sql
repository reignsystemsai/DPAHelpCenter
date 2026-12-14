-- Normalize live copy in place so template IDs, queued references, and release switches stay intact.
create function pg_temp.assistance_copy(copy text, spoken boolean)
returns text language sql immutable strict as $$
  with wording as (
    select case when spoken then ' or ' else ' / ' end as joiner,
      $re$(?:[[:space:]]|&nbsp;|<br[[:space:]]*/?>|\\[nr])*(?:and|or|&amp;|&#0*38;|&#x0*26;|&|\+|/)(?:[[:space:]]|&nbsp;|<br[[:space:]]*/?>|\\[nr])*$re$ as separator
  ), normalized as (
    select regexp_replace(copy,
      '\m(down[ -]payment)' || separator || '((?:your[[:space:]]+)?closing costs)\M',
      '\1' || joiner || '\2', 'gi') as value, separator, joiner
    from wording
  )
  select regexp_replace(
    regexp_replace(value,
      '\mClosing costs' || separator || '(?:your[[:space:]]+)?down[ -]payment\M',
      'Down payment' || joiner || 'closing costs', 'g'),
    '\mclosing costs' || separator || '(?:your[[:space:]]+)?down[ -]payment\M',
    'down payment' || joiner || 'closing costs', 'gi')
  from normalized
$$;

-- Keep line breaks and markup outside the matched phrase. The joiner is the only
-- channel-specific wording. Voice scripts retain their prior version in history.
do $wording$
begin
  update public.daisy_call_scripts
  set content = pg_temp.assistance_copy(content::text, true)::jsonb,
      version = version + 1,
      updated_at = now(),
      history = history || jsonb_build_array(jsonb_build_object(
        'version', version, 'title', title, 'category', category, 'direction', direction,
        'content', content, 'saved_at', now(), 'reason', 'Standardize assistance wording'))
  where archived_at is null and deleted_at is null
    and content is distinct from pg_temp.assistance_copy(content::text, true)::jsonb;

  update public.prephub_outreach_scripts
  set content = pg_temp.assistance_copy(content::text, channel = 'call')::jsonb
  where content is distinct from pg_temp.assistance_copy(content::text, channel = 'call')::jsonb;

  update public.prephub_credit_journey_templates
  set subject = pg_temp.assistance_copy(subject, channel = 'call'),
      preview = pg_temp.assistance_copy(preview, channel = 'call'),
      body = pg_temp.assistance_copy(body, channel = 'call'),
      buttons = pg_temp.assistance_copy(buttons::text, false)::jsonb,
      branches = pg_temp.assistance_copy(branches::text, channel = 'call')::jsonb
  where row(subject, preview, body, buttons, branches) is distinct from row(
    pg_temp.assistance_copy(subject, channel = 'call'),
    pg_temp.assistance_copy(preview, channel = 'call'),
    pg_temp.assistance_copy(body, channel = 'call'),
    pg_temp.assistance_copy(buttons::text, false)::jsonb,
    pg_temp.assistance_copy(branches::text, channel = 'call')::jsonb
  );

  update private.prephub_live_sequence
  set templates = pg_temp.assistance_copy(templates::text, false)::jsonb
  where id and templates is distinct from pg_temp.assistance_copy(templates::text, false)::jsonb;

  if exists (
    select 1 from public.daisy_call_scripts
      where archived_at is null and deleted_at is null
        and content is distinct from pg_temp.assistance_copy(content::text, true)::jsonb
    union all
    select 1 from public.prephub_outreach_scripts
      where content is distinct from pg_temp.assistance_copy(content::text, channel = 'call')::jsonb
    union all
    select 1 from public.prephub_credit_journey_templates
      where row(subject, preview, body, buttons, branches) is distinct from row(
        pg_temp.assistance_copy(subject, channel = 'call'),
        pg_temp.assistance_copy(preview, channel = 'call'),
        pg_temp.assistance_copy(body, channel = 'call'),
        pg_temp.assistance_copy(buttons::text, false)::jsonb,
        pg_temp.assistance_copy(branches::text, channel = 'call')::jsonb
      )
    union all
    select 1 from private.prephub_live_sequence
      where id and templates is distinct from pg_temp.assistance_copy(templates::text, false)::jsonb
  ) then
    raise exception 'Assistance wording verification failed in live templates';
  end if;
end;
$wording$;

drop function pg_temp.assistance_copy(text, boolean);
