-- Where each of a realtor's clients is after readiness: documents, application, pre-approval. Server only.
create function public.prephub_realtor_stages(p_leads uuid[]) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_object_agg(i, jsonb_build_object(
    'docs', (select jsonb_agg(jsonb_build_object('label', d->>'label', 'done', (d->>'done')::boolean)) from jsonb_array_elements(private.prephub_file(i)->'items') d where d->>'step' = '5' and d->>'k' <> 'rep'),
    'applied', exists (select 1 from public.prephub_applications a where a.lead_id = i and a.submitted_at is not null),
    'letter', exists (select 1 from private.home_files h where h.lead_id = i and h.approved_at is not null and h.not_yet_at is null and h.letter_path is not null))), '{}')
  from unnest(p_leads) i;
$$;
revoke all on function public.prephub_realtor_stages(uuid[]) from public, anon, authenticated; grant execute on function public.prephub_realtor_stages(uuid[]) to service_role;
