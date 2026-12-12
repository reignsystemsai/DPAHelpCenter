# WhatsApp Assistant Phase 1

Lifestyle 6 uses its existing owner session to read the PREPHUB database through the `make-draft` Edge Function. The bridge credential is independent of YCloud and #319. Save its hash in Supabase Vault as `wa_lifestyle_bridge_digest` and the corresponding server-only Sites environment variable as `WA_LIFESTYLE_BRIDGE_KEY`.

After the owner approves the provider in #319, they complete YCloud's official Coexistence signup and QR scan. Use the existing Business app number and the owner's Meta Business Portfolio. Confirm the current app version first. Configure the YCloud webhook for `whatsapp.inbound_message.received`, `whatsapp.smb.message.echoes`, `whatsapp.smb.app.state.sync`, `whatsapp.business_account.updated`, and `whatsapp.business_account.deleted`. The callback is `/functions/v1/ingest-message` on the PREPHUB Supabase project. Configure `YCLOUD_WEBHOOK_SECRET`, `WA_WABA_ID`, on Supabase; the accepted business number comes from `wa_connection.business_phone`. The ingress accepts a signed request only and ignores history and group events. The ingestion function does not have a sending action.

Set `OPENAI_API_KEY` on Supabase to use the model for eligible non-Partner drafts. Without that key, approved group wording remains available. Special 1 and Special 2 have separate contact sheets. Their draft wording is bounded, and the other sheet is consulted only by the local output check. Personal sheets and contact names are seeded in the private database. The version field represents tenths, so integer 10 is v1.0. Phase 1 records app echoes without modifying any skill sheet.

The owner can classify new contacts in Messages after a routine #319 card. After approval A8F3C8861 and the owner's QR signup, set `YCLOUD_API_KEY` as a server-side Supabase secret. YCloud must have a valid signed inbound event for the configured number before the API is ready.

A trusted owner click supplies a unique tap ID. The signed-in Site adds the owner identity and server timestamp. The database logs and reserves the tap before any provider call. Reservations bind the draft revision, recipient, and text. Replays and uncertain outcomes do not retrigger dispatch. A valid open 24-hour window permits one synchronous free-form send. An expired window returns WhatsApp Click to Chat. API acceptance is recorded separately from the app's sent-message echo. There are no templates, group auto-send settings, SMS paths, or background dispatch jobs.

Run `node --test integrations/whatsapp-assistant/phase1.test.mjs` for the local no-send checks. From the release checkout, `node integrations/whatsapp-assistant/apply-site.mjs <lifestyle-site-checkout>` applies the reviewed Site changes to the owned Site source.

Old-number web imports use `old_number_web_export` provenance and append per-contact style signals. Importing history does not create drafts, update the API service window, or send messages.
