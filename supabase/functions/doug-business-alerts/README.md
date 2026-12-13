# Business Alerts

The production workflow applies the alert migration and deploys the alerts endpoint and audit worker. The alert inbox is owner-only in Manager. Lifestyle 6 uses a server-only read key in the `x-business-alerts-key` request header. Store its SHA-256 hex digest in Supabase Vault as `doug_business_alerts_read_digest`. Use a distinct key for POST in Vault as `doug_business_alerts_ingest_key`. The Edge Function also supports equivalent server-only environment keys.

Use a stable unique `event_key`, supported `kind`, `source`, `summary`, and `next_step`. Keep personal and consumer financial details out of the feed. The half-hour scorecard records worker transitions, and the readiness outbox records generic lead alerts. The daily status is written to the inbox at 6 p.m. Eastern. Routine alerts and daily status never invoke the SMS provider.

Critical approval events must explicitly set `urgency` to `critical`. SMS also requires owner consent and an enabled release setting (`doug_business_alerts_sms_enabled` in Vault or `BUSINESS_ALERTS_SMS_ENABLED` in the function environment). The endpoint uses the existing Twilio credentials and business line. `sent` in the result means the provider accepted the message, and does not establish handset delivery. Replay returns the previous outcome. An uncertain provider outcome does not trigger an automatic resend.

## Owner approval RCS

Use a dedicated Twilio Messaging Service in the same account as the existing DPA SMS number. Configure its incoming-message webhook at `https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-sms?action=approval-rcs` using POST and configure provider opt-out handling. Assign the DPA Help Center RCS sender to that service. The current business number is the explicit Twilio SMS fallback. The approval worker still submits one notice and the approved/declined decision stays bound to its original card.

Create a Twilio Content template with this body:

```json
{
  "friendly_name": "dpa_owner_approval_yes_no",
  "language": "en",
  "variables": {
    "1": "Test an approval",
    "2": "AAAAAAAAAAAAAAAAAAAAAA",
    "3": "https://www.dpahelpcenter.com/a/#AAAAAAAAAAAAAAAAAAAAAA"
  },
  "types": {
    "twilio/card": {
      "body": "{{1}}",
      "actions": [
        { "type": "QUICK_REPLY", "title": "YES", "id": "approval:yes:{{2}}", "chip_list": true },
        { "type": "QUICK_REPLY", "title": "NO", "id": "approval:no:{{2}}", "chip_list": true }
      ]
    },
    "twilio/text": { "body": "{{1}}\nTap to answer YES or NO:\n{{3}}" }
  }
}
```

After Doug accepts the Twilio tester invitation, set the `doug_approval_rcs_config` Vault entry to a JSON object with `tester_confirmed: true`, the native `sender` address (including the `rcs:` prefix), the dedicated Messaging Service SID in `service`, and the Content Template SID in `content`. Keep the RCS option off until the sender is attached to that service. Validate with a single test approval and verify `decision_source = 'rcs'` after Doug taps a chip.
