# Dot Instagram rollout

Doug approved the all-contact rollout after ManyChat routing and SMS consent pass. The default stays in pilot mode. `DOT_IG_PILOT_CONTACTS` is a comma-separated list of owner-controlled contact IDs and defaults to Rico’s approved contact. Set `DOT_IG_ROUTE_MODE=live` only after the pilot passes. Keep the authenticated callback and the consent and messaging-window checks.

## Pilot

Apply the agent migration after the legacy two-step opener objects already exist. Deploy with `agent-entry.ts` and bundle the agent playbook. Use Instagram Default Reply on every inbound DM and exclude story replies. The authenticated request uses the current ManyChat contact ID, first name, latest inbound text, and the provider’s timestamp for that inbound interaction in ISO 8601 with timezone. Supply a stable event ID if available. When the timestamp is trustworthy and the event ID is absent, the handler deduplicates against the timestamp and message. Without trusted timestamp data, SMS consent stays off.

- Verify two owner-controlled contacts exchange different messages without reading each other’s state, history, or opener.
- Verify that a contact without a uniquely linked active PREPHUB lead and number cannot accept SMS consent. For the pilot, use an explicitly controlled fixture. Verify the official disclosure was delivered in the Instagram inbox and the contact's new exact YES produced one PREPHUB consent record with the same lead, phone, contact ID, disclosure, and timestamp. Verify unsolicited YES, opt-out, and replay leave consent unchanged. Consent only affects SMS.
- Confirm that the comment-triggered flows, story-reply flows and existing timer still work. Preserve the handoff tag and verify Doug owns the conversation after a handoff.
- Once the pilot succeeds, expand Default Reply and switch off both Auto-send links in DM flows and the PREPHUB Lead Capture + SMS Opt-in DM-keyword flow. Verify comment and story flows remain enabled. Keep the legacy lead intake intact until the replacement can link new contacts through verified PREPHUB intake as well as returning contacts.

The new thread migration carries forward the prior test contact’s opener claim. Earlier Instagram messages are not imported. The assistant turn in PREPHUB records the reply returned to ManyChat. Delivery verification comes from the Inbox.

## Verified PREPHUB status
Apply the status migration and publish the PREPHUB connection page before enabling `DOT_IG_PREPHUB_STATUS=enabled` in the approved environment. Leave it off until those dependencies are verified. The service-only `get_prephub_status` RPC uses an existing unique ManyChat contact association or a verified account connection. An email typed in an Instagram DM only starts the connection. The person signs in to the matching PREPHUB account and confirms before Dot can read it. Review conflicted or inactive records with Doug.
 
The database reads the same saved score, readiness workbook sections, plan request, and Auth sign-in timestamp used by Daisy. Dot writes compact DM notes to `lead_notes` alongside Daisy's call notes. Daisy’s outbound snapshot includes the latest Dot note, and Dot has the latest recorded Daisy call status for context. Readiness, plan, login, and SMS settings are not editable by this skill.

### No-send dry run against a real PREPHUB test record
Read-only data on Dec 12, 2026. Saved score: 75%. Credit, Income & debts, and Work history done. Taxes remaining. No plan request. Last PREPHUB sign-in Dec 5 at 10:46 p.m. ET. The agent ran locally with that snapshot. The secure connection, isolation and timeline writes were exercised in a local database, separately from the real record.

- **Simulated Instagram contact:** I got 50%
- **Dot, unmatched:** What email did you use on the assessment?
- **After the simulated email reply:** Open the link and sign in to confirm your PREPHUB account. Then message me here so I can check your saved progress. **Connect PREPHUB**.
- **Dot, using the verified record:** PREPHUB shows you still have taxes to work on. Log in to PREPHUB to see your steps. Want me to show you the plan that fits? **Log in to PREPHUB**.
- **Simulated Instagram contact:** Yes
- **Dot:** Open PREPHUB to review your plan options. Which step would you like help with? **Tax plan**.
