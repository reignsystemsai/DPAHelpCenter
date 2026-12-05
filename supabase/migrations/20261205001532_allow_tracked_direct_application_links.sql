-- Allow the new application CTA and preserve previously delivered links.
create or replace function private.prephub_journey_destination_allowed(p_action text, p_url text)
returns boolean
language sql immutable set search_path = ''
as $$
  with patterns as (
    select '[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}' as uuid,
      'https://www[.]dpahelpcenter[.]com' as site,
      '/webinar/0016b202-fa65-4d48-ba26-7dbbc2344bde' as webinar
  ), tracking as (
    select *, '([?](ref='||uuid||'(&touch='||uuid||')?|touch='||uuid||'(&ref='||uuid||')?))?' as query
    from patterns
  )
  select coalesce(case p_action
    when 'workshop' then p_url ~ ('^'||site||'(/prephub/video[.]html#'||uuid||'|'||webinar||'(#room='||uuid||')?)$')
    when 'application' then p_url ~ ('^'||site||'(/application/|/application/'||query||'#entry='||uuid||
      '|/prephub/open[.]html'||query||'#'||uuid||')$')
    when 'reel' then p_url = 'https://www.instagram.com/reel/Dgb3AwNxzg7/'
    else false end,false)
  from tracking
$$;

