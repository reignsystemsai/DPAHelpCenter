# Lifestyle 6 voice

The owner signs into Lifestyle 6 on a phone and opens its microphone control. The token endpoint checks the active Manager owner role and issues a 60-second, microphone-only grant for one two-participant room. The room dispatches only the named Lifestyle agent. The agent leaves after 10 minutes or when the owner disconnects. Raw audio recording is disabled by the agent.

The browser retains its authenticated Manager session. The voice worker uses LiveKit RPC, and the browser carries out calls only for the named agent in its current private room. The starter module uses the shared #319 list and decision RPCs. Supply the canonical worker-status and idempotent task-queue adapters from Lifestyle 6 when mounting the controls. Until those adapters are wired, status and task dispatch report that the capability is unavailable.

For an approval, Doug hears the current summary and a one-time four-digit challenge. A final audio transcript must be exactly yes or no plus that challenge. A new task is read back separately and requires confirm plus its challenge. The browser consumes the challenge before the write and binds it to the exact approval row or task. The model cannot invoke the decision handler. Platform-managed approvals remain in their platform.

## Preview release

Set the existing Manager Supabase project URL and publishable key in the Site adapter and supply Doug’s authenticated Manager session through the owner-authenticated Site bridge. Keep the publishable key separate from all service and media credentials. Stage the site controls from `mobile.mjs` and wire the existing worker queue to `site-adapters.mjs`. Deploy the named agent to the existing LiveKit project using the environment variables already used for that project. Give the voice agent its own backend-only OpenAI key. The token function requires `LIFESTYLE_VOICE_ENABLED=true` and can allow one preview origin through `LIFESTYLE_VOICE_PREVIEW_ORIGIN`.

Run `node --test services/lifestyle-voice/bridge.test.mjs` before deployment. In an owner-only preview, verify signed-out denial, mobile microphone/audio, exact YES and NO on synthetic business approvals, a synthetic queued task, and rejection of a repeated code. Verify the Site stops after disconnect and that recordings and provider observability capture are disabled before using real business approvals. Keep the phone-number route disabled until an authenticated SIP entry verifies the owner beyond caller ID. No phone number is purchased or configured by this PR.

## Monthly budget estimate, December 12, 2026

For an even speaker split, plan on about 300 input and 600 output audio tokens per conversation minute. At $10/$20 per million audio tokens for gpt-realtime-2.1-mini, that is $0.015/minute. Use $0.02/minute as a budgeting assumption with a reserve for text context and scripted readback. Actual usage varies with speech balance, idle time and repeated context.

| Use | Mobile browser mic | Optional Twilio local dial-in budget |
| --- | --- | --- |
| 300 conversation minutes | $6 | $10.90 |
| 600 conversation minutes | $12 | $20.65 |

The browser figures assume the current LiveKit project has enough remaining included usage. Build includes 1,000 agent-session minutes with a hard cap. Ship is $50/mo and includes 5,000 minutes. The dial-in column adds a $1.15 local Twilio number and a conservative $0.0125/minute consisting of local inbound and SIP interface rates. Confirm the selected route’s actual charges. Taxes, SMS, international mobile-carrier charges, and any required LiveKit tier change are excluded.

Sources verified December 12, 2026: [OpenAI pricing](https://developers.openai.com/api/docs/pricing), [OpenAI audio token calculation](https://developers.openai.com/api/docs/guides/voice-latency-cost?voice-api=realtime), [LiveKit pricing](https://livekit.com/pricing), [Twilio US voice rates](https://www.twilio.com/en-us/voice/pricing/us).
