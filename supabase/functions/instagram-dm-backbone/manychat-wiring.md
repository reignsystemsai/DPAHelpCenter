# PREPHUB Instagram DM draft

The draft lives in ManyChat under **PREPHUB Instagram DM - ManyChat Backbone**. The Instagram Default Reply and existing comment and story triggers are separate from this draft.

## Native steps and integrations

| Step | ManyChat behavior | Integration |
|---|---|---|
| 1 | Route a greeting or ad share to the greeting block. Wait for a reply. A first-message question gets the first name, a short Dot answer and the state choices. | `classify` at `hello` and `greeting_reply`. Use `off_script` only for the routed question. |
| 2 | Offer Florida, Georgia and Somewhere else. Wait. Keep the out-of-area close terminal. | `classify` at `state` for typed replies. Save FL or GA once. |
| 3 | Send one portrait state program card with the interest question and only Yes!. Dot handles a typed decline with one polite reply and the live link. | `program_card` for the slot, with the selected state. |
| 4 | Show one portrait live card with Save my spot. The click opens the event and advances to Step 5. With no interaction, the single eligible one-hour timeout advances instead. | `next_live_event` with `first: true` and `dynamic_block: true`. |
| 5 | Send the readiness prompt in one bubble and wait. Put the fixed lowercase `/ig` URL behind the requested “Start here → Get my assistance” button. Later gets one reply with the readiness and live buttons. | `classify` at `readiness`. The live-card timeout is claimed atomically and skips an advanced, paused, handed-off or expired conversation. |
| 6 | Always ask for the email when the lead says they completed the form. | Native input, with the prior raw email available for a suffix-only correction. |
| 7 | On a verified match send one personalized 1170 × 2532 card showing the first name, actual readiness percentage and four area statuses. Offer each pending area and Open PREPHUB, or the application at 100%. Retry once after a miss, then accept a self-reported score and areas. | `get_prephub_status`, setting `second_miss` only after the first miss. The lookup requires a verified contact association and uses the contact's linked email, phone or IG handle and name. |
| 8 | Show the selected section’s plan and the Open PREPHUB button. | `plan`, then `save_fields` with the plan. |
| 9 | Collect the timeline. Queue a branded email only for an eligible, verified lead. | `save_fields` at `timeline`. Check the receipt before promising a scheduled check-in. Dated email uses the existing daily nurture deduplication, with no Instagram follow-up. |
| 10 | Show one portrait live card acknowledging the timeline, with Save my spot. The tap opens the event and advances to wrap-up. The same one-hour timeout applies. | `next_live_event` with `first: false` and `dynamic_block: true`. |
| 11 | Ask the wrap-up question once, then assign the Inbox chat to Doug or send the thank-you. | `handoff_to_doug` records the handoff. ManyChat’s native assignment action must select Doug. |

Use a server-side POST with the separate `X-Instagram-Backbone-Key`. For step-specific calls, send the ManyChat contact ID, the active stage, the inbound message, and any named fields required for the action. Use each inbound event ID consistently for retry-safe writes. Pass the contact thread and active step to `off_script` only when the fixed route returns an unmatched reply. The response asks the current question or preserves its buttons. A pause or handoff does not resume the step.

## Test boundaries

`node supabase/functions/instagram-dm-backbone/transcript-check.mjs` runs the fifteen dry-run input sequences with the new draft copy, router and Dot replies. It uses fabricated 50% and 100% readiness records and records no sends. A native ManyChat simulator test covers its visible content blocks. The simulator does not execute External Requests or delays. Run the separate Instagram pilot before changing the Default Reply. Keep the callback in pilot mode with the selected ManyChat contact ID until the live cutover is independently approved.

Production must provision a dedicated webhook key and verified PREPHUB account links before returning private scores. An email found by itself is not an identity proof. An unlinked contact gets the existing retry and self-report alternatives. 

## Returning leads and nightly sweep

Record provider inbound and outbound events with the `record_message` action (event ID, provider timestamp, direction and body). When a new inbound is recorded, ask `returning_lead` about that same event before replaying any native prompt. It resumes the saved route when the lead returns after a gap. Keep the provider handoff flag current. A paused or closed conversation does not qualify for automatic outreach.

The scheduled sweep runs at 11 p.m. Eastern with a separate server-only key. The cron hook is dormant until the key is provisioned and delivery also requires live mode, the provider handoff field, a scoped ManyChat credential, and the verified native flow targets. The sweep only works from captured PREPHUB Instagram history. Validate inbound and outbound capture, reply status, native relay targets and human assignment from the ManyChat pilot before enabling background sends.

The reviewed automated routes are selected by saved step and action, for unanswered inbound messages. Missing mappings and unavailable provider flags skip the send. A confirmed send is counted in an idempotent recap in Lifestyle 6 Business Alerts. An uncertain send is held to avoid duplicating a message. The sweep never sends an SMS or changes nurture consent.

The private readiness renderer requires a scoped credential and writes PNGs to the private readiness bucket for short-lived signed delivery. Confirm native image fetch and tap-to-advance in the pilot. The requested 30-character readiness button exceeds the ManyChat character limit, and must be resolved before publishing. With three or four open areas, the areas use Instagram quick replies and Open PREPHUB remains a URL button. The portrait image and its text with controls share one Dynamic Block response, with no follow-up until a reply, tap or eligible one-hour timeout. Instagram receives separate image and text entries in that response.

The account match also supports an existing PREPHUB session through the trusted PREPHUB backend. When the verified account email matches one active record, the current Instagram handle is saved to that lead’s Instagram conversation and no prior Instagram link is needed. The session is never stored in ManyChat. The lookup continues to reveal only the name, readiness percentage and area names to the verified account holder.
