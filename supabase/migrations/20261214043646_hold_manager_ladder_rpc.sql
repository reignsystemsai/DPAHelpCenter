-- Pause the Manager ladder endpoint until the owner approves the staged UI.
-- Related report and booking code continues to use private evidence tables.
revoke execute on function public.manager_engagement_ladder(uuid[]) from authenticated;
