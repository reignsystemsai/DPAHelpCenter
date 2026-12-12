# Business Alerts

Apply the migration before deploying `doug-business-alerts`. Deploy the adjusted audit worker alongside it if enabling owner SMS. The flag `BUSINESS_ALERTS_SMS_ENABLED=true` starts immediate decision texts and the daily status and switches routine owner SMS from the audit worker to the private feed. The audit email and lead messaging paths continue independently.

Worker producers and the credit repair acknowledgment handler post an authenticated event after confirming the underlying result. Send a stable unique `event_key`, a supported `kind` and `source`, `summary`, and `next_step` strings. Avoid personal or consumer financial details. The half-hour scorecard records observed worker transitions and the readiness outbox logs hot leads without a duplicate SMS.

Only `approval_needed` requests an immediate SMS. Put the coded reply instruction from #319 in `next_step`. The SMS includes the stable event key for reference. The initial POST and a duplicate response expose that key and the recorded `sms_status` so #319 can begin its reminder timer after Twilio accepts. Use a different stable event key for the reminder. An uncertain receipt does not trigger an automatic resend.

The daily status counts the previous 6 p.m. to current 6 p.m. Eastern period and claims one stable date key. It attempts delivery between 6 and 7 p.m. Eastern. The cron job requires Vault entries `doug_business_alerts_url` and `doug_business_alerts_ingest_key`.

Use distinct server-side `BUSINESS_ALERTS_READ_KEY` and `BUSINESS_ALERTS_INGEST_KEY` values and the `x-business-alerts-key` request header. Configure the read key on the Lifestyle 6 server only. The function uses the existing Twilio account and messaging service credentials. The production release workflow requires explicit function onboarding and checks the active function's authentication configuration before it applies migrations. Release requires a verified worker status transition, an eligible hot-lead fixture, and a synthetic partner acknowledgment. Partner messages remain independently gated.
