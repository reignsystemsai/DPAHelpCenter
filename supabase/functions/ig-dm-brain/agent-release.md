# Dot Instagram agent release

The production rebuild is pending the five real-model tests and Doug’s approval. Use contact `1410084545` only.

## Preview verification

Run the Responses API against the isolated preview with a fresh synthetic thread for Rico. The preview returns a transcript and tool calls without sending a DM or writing PREPHUB data. Carry each response and the resulting fields and opener flag into the next turn.

1. Send `hi` and verify a greeting and an invitation to say how Doug can help.
2. Send `Dot` and verify a natural response with no full opener.
3. Send `can you help me?` and verify the reply clarifies the request or advances toward the assessment.
4. Establish a purchase-state question, then send `florida`. Verify that the model saves `FL` and selects the exact opener with the Florida line and Start assessment button.
5. Send `florida` again. Verify that the opener and its button do not repeat.

## Authorized release

Apply the agent thread migration after the existing two-step migration. Deploy with `agent-entry.ts` as the Edge Function entry point and bundle `agent-playbook.md` as a static file. Set `DOT_IG_CALLBACK_SHA256` to the existing ManyChat callback credential’s SHA-256 digest. Keep the same authenticated callback, contact gate, and timer. Have the ManyChat handoff-tag flow assign the conversation to Doug when the `Dot needs Doug - 294` tag is added. Test contact isolation, a full inbound exchange, one-time delivery, and the human handoff before extending coverage.

The PREPHUB test conversation stores its fields and the full thread captured by this agent. The migration carries forward any saved state and opener claim from the previous test implementation. It does not import earlier Instagram messages or add a real lead. Captured assistant messages represent the response returned to ManyChat. Provider delivery must be verified in the inbox.
