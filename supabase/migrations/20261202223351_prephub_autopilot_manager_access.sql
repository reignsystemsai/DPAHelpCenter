alter policy autopilot_manager_read_settings on public.prephub_autopilot_settings using ((select private.is_manager()));
alter policy autopilot_manager_read_videos on public.prephub_autopilot_videos using ((select private.is_manager()));
alter policy autopilot_manager_read_leads on public.prephub_autopilot_leads using ((select private.is_manager()));
alter policy autopilot_manager_read_jobs on public.prephub_autopilot_jobs using ((select private.is_manager()));
alter policy autopilot_manager_read_video_links on public.prephub_autopilot_video_links using ((select private.is_manager()));
alter policy autopilot_manager_read_copy on public.prephub_autopilot_copy using ((select private.is_manager()));
