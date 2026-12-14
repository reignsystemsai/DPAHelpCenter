# Dot QC Watch

The dedicated worker runs every minute through the scoped Supabase cron and receives authenticated Backbone observations for account fb3752972. It logs duplicate messages, repeat Step 1, and verifiable Dot policy mismatches. An incident creates a local hold, requests the ManyChat QC hold tag, saves an unsent draft to Lifestyle 6 Business Alerts, and opens a normal owner decision. Until the Backbone trigger checks the tag, the hold gates the instrumented Dot callbacks only.

## Coverage gates

Provider actions and incident drafts remain disabled until the native flow is verified to check the QC hold tag. Set provider_holds_verified in private.dot_qc_settings after that verification. Detection can run independently.

The five-minute no-answer rule and the one 15-minute owner text remain off while the private dot_qc_settings.native_reply_coverage_since field is null. Enable it only after you have confirmed fresh inbound events and all actual outgoing Backbone steps and Dot replies appear in the event store. Use a current or future timestamp for the verified cutover. This prevents a missing sent event from creating a false silence alarm.

## Approval and sends

The draft appears in full in the approval card. A recorded YES, a recent lead inbound, a confirmed hold and fresh context are required to reserve one send. A newer message makes the draft stale. An uncertain result is not retried. ManyChat must accept the approved message before the worker removes the hold. A NO keeps the hold for manual handling. The daily Business Alerts summary posts once per Eastern date after 6 PM ET.

The worker never edits the ManyChat flow. The existing account API key and owner approval notice worker are used without moving credentials to GitHub.
