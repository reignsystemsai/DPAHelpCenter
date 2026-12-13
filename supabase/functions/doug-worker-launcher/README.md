# Worker Launcher

The launcher stores owner tasks privately and serves one active lease per worker lane. The release switch starts disabled. The database migration depends on the live Business Alerts (#317) and Shared Approvals (#319) migrations.

## Site and providers

Manager can call `doug_worker_ticket_submit` and `doug_worker_ticket_list` with its signed-in owner session. The existing Lifestyle Site uses a separate owner session. Its server validates the signed HttpOnly owner cookie and the approved Site origin before proxying owner requests to this worker function. Keep `DOUG_WORKER_LAUNCHER_LIFESTYLE_KEY` distinct from worker and approvals keys, and attach it as `x-worker-launcher-lifestyle-key` on server-to-server requests only.

- `{"action":"submit","event_id":"…","request":"…","lane":"gate"}` returns the canonical ticket ID. Reuse the event ID if the submission response is lost. Gate is the default if no lane is supplied.
- `{"action":"list"}` returns the private status view.

SMS and voice adapters supply a stable provider event ID to `doug_worker_ticket_verified_intake` after validating both the event and the owner. This RPC accepts service-role callers only. The existing signed Twilio receiver should recognize an explicit owner task command before its regular inbound handling. Native voice is gated on #320.

## Worker API

An existing authenticated worker runner sends POST requests to `doug-worker-launcher` with its lane in `x-worker-lane` and the matching secret in `x-worker-secret`. Supply the backend-only `DOUG_WORKER_LAUNCHER_KEYS` JSON mapping with a distinct key of at least 32 characters for each connected lane.

- `{"action":"claim"}` returns the next ticket or null. Send only when the lane is idle. No new cron runs are scheduled by the launcher.
- `{"action":"report","id":"…","lease":"…","outcome":"progress","detail":"…"}` records progress and extends the lease. Outcomes also include `retry`, `blocked`, `approval`, and `completed`.
- For completion, record concrete verification evidence in `evidence`. Use the same `event_key` across retry attempts, and on resumption bind the approved action to `approval_event_key`. Check the action's existing platform and publication requirements before execution.
- An approval report creates one routine #319 request with the worker's action-specific text (at most 115 characters). The launcher consumes the YES continuation transactionally when resuming its ticket. NO and expiry stop the ticket. Completion and blockers are logged in Business Alerts without sending SMS.

The launcher stores task text for the approved worker runtime, which supplies execution and verification. An integration should restrict each worker to authorized business operations and preserve platform approvals.

Before activation, confirm #317/#319 and scoped pilot availability. In staging, connect the actual worker runner and owner bridge, then verify owner intake, provider rejection and replay, a real automatic claim through verified completion, an abandoned lease recovery, decision handling, and a blocker in Business Alerts. Activate only the validated environment by setting `private.doug_worker_launcher_settings.enabled` to true for the singleton row.
