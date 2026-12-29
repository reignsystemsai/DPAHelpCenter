-- Run at go-live with the 600 credit step.
do $$ declare d text; begin
 d := pg_get_functiondef('private.initialize_lead_operations'::regproc); execute replace(d,'new.credit_score < 640','new.credit_score < 600');
 d := pg_get_functiondef('public.preparation_task_event'::regproc); execute replace(d,'coalesce(l.credit_score,0)<640','coalesce(l.credit_score,0)<600');
 d := pg_get_functiondef('private.ml_people'::regproc); execute replace(d,'when fixed >= 640 and cs < 640 then 25','when fixed >= 640 and cs < 600 then 25');
end $$;
-- Existing 600 to 639 clients keep their saved score until reviewed one by one, so nobody gets a surprise 100% email.
