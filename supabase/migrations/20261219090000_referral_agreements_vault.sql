-- Referral Agreements vault (Manager → Tools → Referral Agreements): every La Rosa Realty Referral Agreement
-- signed by a realtor in LeadLeve, owner-only. Records stay in public.ws_referral_agreements; this only reads them.
create or replace function public.manager_referral_agreements()
returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if not exists(select 1 from public.manager_members where user_id = auth.uid() and active and role = 'owner') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'agreements', coalesce((select jsonb_agg(to_jsonb(x) order by x.signed_at desc) from (
      select a.id, a.version, a.agent_name, a.agent_email, a.agent_phone, a.license_number, a.license_state,
             a.broker_name, a.broker_license, a.broker_address, a.broker_phone, a.broker_email,
             a.signature, a.signature_image, a.signed_at, a.signed_ip, a.doc_hash,
             a.broker_signed_at, a.broker_signer_name, a.broker_signature, a.broker_signature_image,
             w.city, w.state, w.owner_name
        from public.ws_referral_agreements a left join public.ws_workspaces w on w.id = a.workspace_id) x), '[]'::jsonb),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'title', v.title, 'body', v.body,
        'referrer_name', v.referrer_name, 'referrer_signed_at', v.referrer_signed_at,
        'rb_signed_at', v.rb_signed_at, 'rb_signer_name', v.rb_signer_name, 'rb_signature', v.rb_signature, 'rb_signature_image', v.rb_signature_image)) from public.ws_agreement_versions v), '[]'::jsonb));
end $$;
revoke all on function public.manager_referral_agreements() from public, anon;
grant execute on function public.manager_referral_agreements() to authenticated;
