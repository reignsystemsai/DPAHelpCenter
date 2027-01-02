-- The welcome text goes out before the credit text. While a welcome is still waiting, or went out in the last three hours,
-- the credit text stays in the queue. Three hours is the gap it already has after signup.
do $patch$
declare def text := pg_get_functiondef('public.prephub_sms_claim()'::regprocedure); spot text := 'where q.status=''queued'' and not q.is_test and q.due_at<=now() and q.expires_at>now()';
begin
  if def like '%The welcome goes first%' then return; end if;
  if (length(def) - length(replace(def, spot, ''))) <> length(spot) then raise exception 'prephub_sms_claim changed, look again'; end if;
  execute replace(def, spot, spot || $add$
      -- The welcome goes first.
      and not (coalesce(q.context->>'credit_journey','')='true' and exists(select 1 from private.prephub_sms_queue w
        where w.lead_id=q.lead_id and w.kind='welcome' and not w.is_test
          and (w.status in ('queued','working') and w.expires_at>now() or w.status='sent' and w.attempted_at>now()-interval '3 hours')))$add$);
end $patch$;
