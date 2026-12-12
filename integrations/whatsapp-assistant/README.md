# WhatsApp Web Reader

Chrome watches the approved WhatsApp Web Lists, uses native chat navigation to read changed one-to-one conversations, and restores the previous view. It waits while the owner uses the composer or the page and never types or sends a message. Group transcripts and unapproved Lists are excluded. It uses manifest V3 isolated content scripts, holds message bodies transiently, and submits over HTTPS.

The Lifestyle 6 owner creates a one-time pairing code in Messages. It expires after ten minutes and only its hash is kept. Pairing Chrome exchanges the code for a scoped reader token, replacing the previous reader. The extension restricts observatory messages to the signed-in WhatsApp Web top frame. SQL validates identity, List, time, and deduplicates using chat key, timestamp and text. A heartbeat while the WhatsApp Web sidebar is open is checked by a once-per-minute database job, which writes an inbox alert after 30 minutes of silence.

Send uses the existing owner session and same-origin checks. Opening a prefilled `wa.me` chat records the owner's handoff. The owner taps Send in WhatsApp. For a chat with an opaque WhatsApp address, the owner can add the contact's WhatsApp number in Messages. An observed outgoing match can mark a handoff completed. Cloud sending and provider webhook ingress are parked.

Import history stays in the original private records and personal sheets. The reader uses an independent source and starts reading from the next minute after pairing. There is no account migration or WhatsApp provider credential in the extension.

Run `node --test integrations/whatsapp-assistant/phase1.test.mjs` for no-send fixtures.
