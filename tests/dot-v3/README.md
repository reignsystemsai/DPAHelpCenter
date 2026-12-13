# Dot v3 conversation simulator

Use Node 24 or newer. Run from the repository root.

```sh
node tests/dot-v3/run.mjs
```

Pass a local source directory to replay a downloaded Edge Function or compare a deployment candidate against it. The optional second argument writes a JSON trace with the replies, buttons, thread-field changes, lookup calls, model inputs and alerts for every scenario.

```sh
node tests/dot-v3/run.mjs /path/to/local/dot-v3-source /tmp/dot-run.json
```

Each scenario starts with a new synthetic contact thread. Default Reply sends the verified production payload fields `contact_id`, `message_text` and `first_name`. Separate tests exercise optional event IDs and timestamps. The simulator calls the actual Edge Function handler, waits for its background work, and captures the Instagram `sendContent` requests. It advances a test clock for sweeps and checks that the send path stays within 24 hours.

The simulator supplies fixed model responses and uses in-memory stand-ins for Supabase REST, PREPHUB lookup and ManyChat acceptance. Unknown outbound requests fail. It requires no credentials and sends no messages. It does not validate hosted model wording, database triggers, or live ManyChat delivery. Keep those checks on a pilot contact before rollout. The suite reports its scenario pass rate and exits nonzero on failures.
