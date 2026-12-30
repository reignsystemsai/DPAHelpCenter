-- A practice call reached the goodbye with no check-in set. Her closing notes now remind her once, while the person is still on the line.
do $do$
declare d text := pg_get_functiondef('public.prep_tool(uuid,text,jsonb)'::regprocedure); was text := $$perform private.prep_note_keep(p_id); return '{"saved":true}';$$;
begin
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'Not found once: %', was; end if;
  execute replace(d, was, $$perform private.prep_note_keep(p_id);
    if c.result ?| array['ready','follow_at','reminded','not_interested','stopped'] then return '{"saved":true}'; end if;
    update private.welcome_calls set result = result || '{"reminded":true}' where id = p_id;
    return '{"saved":true,"next":"You have not set a check-in yet. Do that now, before the goodbye: ask what day and time work for a check-in, then call save_follow_up. If they already said they do not want one, go on to the goodbye."}';$$);
end $do$;
