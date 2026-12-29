-- Run at go-live with the 600 credit step.
do $$ declare d text; begin
 d := pg_get_functiondef('private.initialize_lead_operations'::regproc); execute replace(d,'new.credit_score < 640','new.credit_score < 600');
 d := pg_get_functiondef('public.preparation_task_event'::regproc); execute replace(d,'coalesce(l.credit_score,0)<640','coalesce(l.credit_score,0)<600');
 d := pg_get_functiondef('private.ml_people'::regproc); execute replace(d,'when fixed >= 640 and cs < 640 then 25','when fixed >= 640 and cs < 600 then 25');
 d := pg_get_functiondef('private.initialize_lead_operations'::regproc); execute replace(d,'new.household_income < 70000','new.household_income < 60000');
 d := pg_get_functiondef('public.capture_daisy_intake_call'::regproc); execute replace(replace(d,$q$qualified:=(a->>'credit_640_plus' in$q$,$q$qualified:=(coalesce(a->>'credit_ready',a->>'credit_640_plus') in$q$),$q$and a->>'income_70k_plus' in$q$,$q$and coalesce(a->>'income_ready',a->>'income_70k_plus') in$q$);
end $$;
-- No bulk score change. A current client only moves up when they confirm that step in PREPHUB themselves (private.prephub_sections_count needs assessed = true).
