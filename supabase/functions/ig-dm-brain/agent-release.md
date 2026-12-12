# Dot Instagram rollout

This release accepts only the two owner-controlled contacts, Cajamoda `391446899` and Rico `1410084545`, at the authenticated entrypoint. An environment change cannot expand this build to all contacts. Broader release requires a reviewed change after both live routing and correctly matched SMS consent gates pass and Doug approves the cutover.

## Protected production configuration

Deploy both functions through the `supabase-production` GitHub environment. The production runner checks for the existing callback digest and OpenAI configuration, a shared attribution secret, a worker authentication secret and the ManyChat app key and published external trigger name. Set these through protected Supabase Edge Function secrets. Use the same worker authentication secret in Vault, with names `dot_ig_worker_secret` and `dot_ig_worker_url`. The URL is the production `dot-event-worker` Edge Function URL. Never copy these values into GitHub issues, chat, or source.

The external trigger must run only for the pilot contacts. Point its authenticated callback at `ig-dm-brain`, pass the current ManyChat contact ID and `event: "proactive"`, and use ManyChat's returned Instagram response. Do not turn on `DOT_IG_PROACTIVE_ENABLED` until the published route and secure configuration are verified. Preserve the existing inbound Default Reply, DM-keyword, comment and story flows.

## Pilot

Apply the agent migration after the legacy two-step opener objects already exist. Deploy with `agent-entry.ts` and bundle the agent playbook. Use Instagram Default Reply on every inbound DM and exclude story replies. The authenticated request uses the current ManyChat contact ID, first name, latest inbound text, and the provider’s timestamp for that inbound interaction in ISO 8601 with timezone. Supply a stable event ID if available. When the timestamp is trustworthy and the event ID is absent, the handler deduplicates against the timestamp and message. Without trusted timestamp data, SMS consent stays off.

- Verify two owner-controlled contacts exchange different messages without reading each other’s state, history, or opener.
- Verify that a contact without a uniquely linked active PREPHUB lead and number cannot accept SMS consent. For the pilot, use an explicitly controlled fixture. Verify the official disclosure was delivered in the Instagram inbox and the contact's new exact YES produced one PREPHUB consent record with the same lead, phone, contact ID, disclosure, and timestamp. Verify unsolicited YES, opt-out, and replay leave consent unchanged. Consent only affects SMS.
- Confirm that the comment-triggered flows, story-reply flows and existing timer still work. Preserve the handoff tag and verify Doug owns the conversation after a handoff.
- Once the pilot succeeds, expand Default Reply and switch off both Auto-send links in DM flows and the PREPHUB Lead Capture + SMS Opt-in DM-keyword flow. Verify comment and story flows remain enabled. Keep the legacy lead intake intact until the replacement can link new contacts through verified PREPHUB intake as well as returning contacts.

The new thread migration carries forward the prior test contact’s opener claim. Earlier Instagram messages are not imported. The assistant turn in PREPHUB records the reply returned to ManyChat. Delivery verification comes from the Inbox.

## PREPHUB status pilot
The two approved pilot contacts can enter the assessment email to link a uniquely matched, active PREPHUB test record immediately. This lookup rejects regular lead records, duplicate matches and records linked to another contact. Existing lead associations are resolved by contact ID. An email typed in a DM cannot attach an ordinary lead record. An unmatched contact can sign in to PREPHUB and tell Dot which areas remain. There is no account-confirmation page for this pilot.

In Instagram, share the saved readiness percentage and names of remaining areas only. Keep financial amounts, credit scores, income, debts, tax details, account activity and documents in PREPHUB. Dot and Daisy log compact notes on the shared timeline. SMS activation and all-lead rollout keep their separate gates.

### No-send checks
The local database verified immediate lookup for an eligible test row, refusal for regular records, pilot-contact scope, and no cross-contact reassignment. The agent check verified the two choices, saved-score precedence, remaining-area names, the self-reported gap path, and filtering of dollar amounts and numeric financial details. No Instagram traffic was sent.

For duplicate owner-test assessments, the pilot can use one claimed, confirmed-account readiness workbook when every active record is explicitly marked as an owner test. The lookup still rejects unrelated ordinary records and unresolved duplicates. Failed email lookup asks once to check spelling. Score replies open with encouragement. Local regressions covered the owner-workbook selection, the email retry, and a model-generated opener through a mocked response.
