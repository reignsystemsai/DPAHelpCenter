-- Link preview requests do not claim invitations. The edge function calls the
-- same claim for a human tap and an authenticated native timer.
create table private.instagram_dm_backbone_invites (
  token uuid primary key default gen_random_uuid(),
  contact_id text not null check (contact_id ~ '^[0-9]{1,30}$'),
  pilot boolean not null,
  first_invite boolean not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  claim_reason text check (claim_reason in ('tap', 'timeout')),
  delivery_status text check (delivery_status in ('accepted', 'uncertain', 'rejected')),
  unique (contact_id, pilot, first_invite)
);

create function public.instagram_dm_backbone_issue_invite(p_contact text, p_pilot boolean, p_first boolean)
returns uuid
language sql security definer set search_path = ''
as $$
  insert into private.instagram_dm_backbone_invites as current_invite(contact_id,pilot,first_invite)
  values (p_contact,p_pilot,p_first)
  on conflict (contact_id,pilot,first_invite) do update set
    token = case when current_invite.created_at < now() - interval '23 hours'
      then excluded.token else current_invite.token end,
    created_at = case when current_invite.created_at < now() - interval '23 hours'
      then excluded.created_at else current_invite.created_at end,
    claimed_at = case when current_invite.created_at < now() - interval '23 hours'
      then null else current_invite.claimed_at end,
    claim_reason = case when current_invite.created_at < now() - interval '23 hours'
      then null else current_invite.claim_reason end,
    delivery_status = case when current_invite.created_at < now() - interval '23 hours'
      then null else current_invite.delivery_status end
  returning token
$$;

create function public.instagram_dm_backbone_claim_invite(p_token uuid, p_contact text, p_pilot boolean, p_reason text)
returns jsonb
language sql security definer set search_path = ''
as $$
  with claimed as (
    update private.instagram_dm_backbone_invites i
    set claimed_at = now(), claim_reason = p_reason
    where i.pilot = p_pilot and i.claimed_at is null
      and i.created_at > now() - interval '23 hours'
      and (
        (p_reason = 'tap' and i.token = p_token and (not p_pilot or i.contact_id = p_contact))
        or (p_reason = 'timeout' and i.contact_id = p_contact and i.first_invite
          and i.created_at <= now() - interval '1 hour')
      )
    returning i.token, i.contact_id, i.first_invite
  )
  select to_jsonb(claimed) from claimed
$$;

create function public.instagram_dm_backbone_finish_invite(p_token uuid, p_status text)
returns void
language sql security definer set search_path = ''
as $$
  update private.instagram_dm_backbone_invites
  set delivery_status = p_status
  where token = p_token and claimed_at is not null and delivery_status is null
$$;

revoke all on function public.instagram_dm_backbone_issue_invite(text,boolean,boolean),
  public.instagram_dm_backbone_claim_invite(uuid,text,boolean,text),
  public.instagram_dm_backbone_finish_invite(uuid,text)
  from public, anon, authenticated;
grant execute on function public.instagram_dm_backbone_issue_invite(text,boolean,boolean),
  public.instagram_dm_backbone_claim_invite(uuid,text,boolean,text),
  public.instagram_dm_backbone_finish_invite(uuid,text)
  to service_role;
