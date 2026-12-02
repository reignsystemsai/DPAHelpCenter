create or replace function public.record_prephub_resend_event(p_provider_id text,p_status text,p_kind text)
returns void language sql set search_path = '' as $$
  update public.lead_communications c
  set status=case when priority.advance then p_status else c.status end,
      metadata=coalesce(c.metadata,'{}'::jsonb)
        ||case when priority.advance then jsonb_build_object('resend_event',p_kind) else '{}'::jsonb end
        ||case when p_kind='opened' then '{"resend_open_seen":true}'::jsonb else '{}'::jsonb end
  from public.lead_communications current_row
  cross join lateral (
    select p_status='failed' or
      (case p_status when 'sent' then 1 when 'delivered' then 2 when 'opened' then 3 when 'clicked' then 4 else 0 end)
      >= (case current_row.status when 'sent' then 1 when 'delivered' then 2 when 'opened' then 3 when 'clicked' then 4 when 'failed' then 5 else 0 end)
      as advance
  ) priority
  where c.id=current_row.id and c.provider='resend' and c.provider_message_id=p_provider_id
    and (priority.advance or p_kind='opened');
$$;
