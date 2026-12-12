# Business Alerts

The production workflow applies the alert migration and deploys the alerts endpoint and audit worker. The alert inbox is owner-only in Manager. Lifestyle 6 uses a server-only read key in the `x-business-alerts-key` request header. Store its SHA-256 hex digest in Supabase Vault as `doug_business_alerts_read_digest`. Use a distinct key for POST in Vault as `doug_business_alerts_ingest_key`. The Edge Function also supports equivalent server-only environment keys.

Use a stable unique `event_key`, supported `kind`, `source`, `summary`, and `next_step`. Keep personal and consumer financial details out of the feed. The half-hour scorecard records worker transitions, and the readiness outbox records generic lead alerts. The daily status is written to the inbox at 6 p.m. Eastern. Routine alerts and daily status never invoke the SMS provider.

Critical approval events must explicitly set `urgency` to `critical`. SMS also requires owner consent and an enabled release setting (`doug_business_alerts_sms_enabled` in Vault or `BUSINESS_ALERTS_SMS_ENABLED` in the function environment). The endpoint uses the existing Twilio credentials and business line. `sent` in the result means the provider accepted the message, and does not establish handset delivery. Replay returns the previous outcome. An uncertain provider outcome does not trigger an automatic resend.
