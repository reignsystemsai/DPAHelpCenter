-- Same change as 20261230361500_home_follow_from.sql, which was never applied: its first number was taken, and a rename is not released.
-- Doug can start the follow-ups for someone who was already on the road before they were turned on. The clock runs from the day he turns it on;
-- the day they applied stays as it was.
alter table private.home_files add column if not exists follow_from timestamptz;
do $do$
declare d text := pg_get_functiondef('private.home_due()'::regprocedure); r record;
begin
  for r in select * from (values ('select q.*, private.home_moved(q.lead_id) moved from private.home_lane() q cross join st where q.base >= st.on_since',
    'select q.lead_id, q.step, greatest(q.base, f.follow_from) base, q.deal, q.data, private.home_moved(q.lead_id) moved from private.home_lane() q cross join st left join private.home_files f on f.lead_id = q.lead_id where (q.base >= st.on_since or f.follow_from is not null)')) v(was, now_is) loop
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'home_due changed'; end if; d := replace(d, r.was, r.now_is);
  end loop;
  execute d;
end $do$;
-- Monique Price, at Doug's word on Dec 30.
insert into private.home_files (lead_id, follow_from) select l.id, '2026-12-30 18:03+00' from public.prephub_leads l join public.prephub_applications a on a.lead_id = l.id where l.id = '37ed0e8d-fbec-4e8b-8e6e-c34b71225345' and a.submitted_at is not null
  on conflict (lead_id) do update set follow_from = excluded.follow_from;
