-- The loan workspace also shows what buyers sent us from PREPHUB, next to what they sent from here.
create or replace function ft_loan_papers(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ws uuid;
begin
  select s.workspace_id into ws from public.ws_sessions s where s.token_hash = encode(sha256(convert_to(coalesce(p_token,''),'UTF8')),'hex') and s.expires_at > now();
  if ws is null or ws is distinct from private.ml_ws() then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'src', x.src, 'client', k.ws_lead_id, 'name', x.name, 'at', x.at) order by x.at desc)
    from (
      select d.id, 'home' src, c.lead_id, coalesce(d.label, 'Purchase contract') name, d.lender_at at
        from public.ft_documents d join public.ft_clients c on c.id = d.client_id and not c.sample
        where d.lender_at is not null and d.saved_at is not null
          and (d.kind = 'other' or not exists (select 1 from public.ft_documents n where n.client_id = d.client_id and n.kind = d.kind and n.saved_at > d.saved_at))
      union all
      select d.id, 'prep', d.lead_id, concat_ws(', ', case d.category when 'identity' then 'Photo ID' when 'pay' then 'Pay stub' when 'w2' then 'W-2' when 'tax' then 'Tax return' when 'bank' then 'Bank statement' when 'contract' then 'Contract' when 'business' then 'Business record' when 'benefit' then 'Benefit letter' else 'Other' end, nullif(d.period_label, '')), max(p.sent_at)
        from public.prephub_document_packets p join public.prephub_documents d on d.id = any (p.document_ids) and d.user_id = p.user_id and d.state = 'saved'
        where p.state = 'sent' and p.recipient = 'info@dpahelpcenter.com' group by d.id, d.lead_id, d.category, d.period_label
    ) x join private.ml_clients k on k.lead_id = x.lead_id and not k.with_credit_team), '[]'::jsonb);
end $$;
