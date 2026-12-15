-- Preserve explicit TEXT call instructions before the generic text and contact normalization.
CREATE OR REPLACE FUNCTION private.doug_contact_fill(p_request text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with base as (
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(p_request,''), '(?i)\m(?:hang\s*up|end\s+(?:the\s+)?call|disconnect)(?:\s+the\s+(?:phone|call))?\M', 'say goodbye', 'g'), '(?i)\s*(and\s+)?(then\s+)?((?:text|send|message)\M[^.!?]{0,120}?)\s*(?:to|at)?\s*\+?1?[\s.(-]*[2-9][0-9]{2}[\s.)-]*[0-9]{3}[\s.-]*[0-9]{4}', ' and \3', 'g'),
                        '\+?1?[\s.(-]*689[\s.)-]*282[\s.-]*8783', 'Doug', 'g'), '\s+(?:to|at)\s*([.!?,]|$)', '\1', 'g'), '\s*(?:(?:to|at)\s*)?\+1?\s*([.!?,]|$)', '\1', 'g') r)
 select case when p_request ~* '^\s*(helix(\s*[,.:]\s*|\s+))?text\s+call\M' then p_request when b.r ~ '[0-9]{3}[^0-9]?[0-9]{3}[^0-9]?[0-9]{4}' then b.r
  else coalesce((select 'Call '||c.name||' at '||c.phone||' now. '||regexp_replace(b.r, '\s+at\s+(his|her|their|the)\s+(verified\s+|saved\s+|usual\s+)?(phone\s+)?number', '', 'i')
   from private.doug_owner_contacts c where b.r ~* ('\m'||c.name||'\M') order by length(c.name) desc limit 1), b.r) end
 from base b $function$;

CREATE OR REPLACE FUNCTION private.doug_helix_route(request text)
 RETURNS TABLE(category text, agent text, worker_lane text)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select route.category,
    case route.category
      when 'lifestyle' then 'mason'
      when 'dpa' then 'render-agent'
      when 'instagram' then 'dot'
      when 'calls' then 'daisy'
      when 'approvals' then 'approvals'
      when 'data' then case when request ~* '\m(google contacts|sync contacts)\M' then 'contacts' else 'dex' end
      else 'dispatcher'
    end,
    case route.category
      when 'lifestyle' then 'mason'
      when 'instagram' then 'nova'
      when 'calls' then 'daisy'
      when 'approvals' then 'iris'
      when 'data' then 'dex'
      else 'gate'
    end
  from (
    select case
      when request ~* '^\s*(helix(\s*[,.:]\s*|\s+))?text\s+call\M' then 'calls'
      when request ~* '^\s*((please|helix)[ ,:]+)*(review|list|show|check|fix|update|queue|open|send|status of)\s+(doug.s\s+|pending\s+|the\s+)*approvals?\M'
        or request ~* '\m(approval worker|approval texts?|approval queue)\M|#319\M' then 'approvals'
      when request ~* '\m(google contacts|sync contacts|sync data|data export|database|supabase|reporting|csv|audit data)\M' then 'data'
      when request ~* '\m(lifestyle[ -]?(6|six)|agents tab|vision board)\M' then 'lifestyle'
      when request ~* '\m(instagram|manychat|dot(-v[0-9]+)?|instagram dms?)\M' then 'instagram'
      when request ~* '\m(daisy|callback|outbound calls?|inbound calls?|call scripts?|phone calls?)\M' then 'calls'
      when request ~* '\m(dpa([ -]?help[ -]?center)?|prep[ -]?hub|down payment assistance|website|landing page)\M' then 'dpa'
      else 'review'
    end as category
  ) route;
$function$;
