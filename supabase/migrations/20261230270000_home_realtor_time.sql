-- A practice call has no client behind it, so it saves nothing and says it worked, like the other practice tools.
create or replace function public.home_realtor_time(p_id uuid, p_words text) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if btrim(coalesce(p_words,'')) = '' then return false; end if;
  if exists (select 1 from private.welcome_calls c where c.id = p_id and c.result ? 'owner_test') then return true; end if;
  insert into private.home_sends (lead_id, touch, who, channel, data) select c.lead_id, 'time:'||c.id, 'realtor', 'sms', jsonb_build_object('said',left(btrim(p_words),160)) from private.welcome_calls c where c.id = p_id and c.lead_id is not null and c.kind in ('track','callback')
    on conflict (lead_id, touch, who, channel) do update set data = excluded.data, status = 'claimed', due_at = now(); return found;
end $$;
