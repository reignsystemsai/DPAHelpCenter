-- Papers the buyer sends to their lender, opened from the buyer's row in the loan workspace.
alter table ft_documents add lender_at timestamptz;
create function ft_loan_papers(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ws uuid;
begin
  select s.workspace_id into ws from public.ws_sessions s where s.token_hash = encode(sha256(convert_to(coalesce(p_token,''),'UTF8')),'hex') and s.expires_at > now();
  if ws is null or ws is distinct from private.ml_ws() then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'client', k.ws_lead_id, 'name', coalesce(d.label, 'Purchase contract'), 'at', d.lender_at) order by d.lender_at desc)
    from public.ft_documents d join public.ft_clients c on c.id = d.client_id and not c.sample join private.ml_clients k on k.lead_id = c.lead_id and not k.with_credit_team
    where d.lender_at is not null and d.saved_at is not null
      and (d.kind = 'other' or not exists (select 1 from public.ft_documents n where n.client_id = d.client_id and n.kind = d.kind and n.saved_at > d.saved_at))), '[]'::jsonb);
end $$;
revoke all on function ft_loan_papers(text) from public, anon, authenticated; grant execute on function ft_loan_papers(text) to service_role;
