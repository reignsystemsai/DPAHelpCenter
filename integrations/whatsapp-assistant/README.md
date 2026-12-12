# WhatsApp Web Reader

Chrome reads visible one-to-one text from the signed-in WhatsApp Web tab when an approved List and a unique matching chat are rendered. The extension never clicks chat rows, reads WhatsApp storage, or sends a message. Unrendered chats, unsupported markup, group chats, and unapproved Lists are skipped. It uses only manifest V3 isolated content scripts and Chrome storage scoped to the extension. It keeps message bodies transient in the content script and submits over HTTPS.

The Lifestyle 6 owner creates a one-time pairing code in Messages. It expires after ten minutes and only its hash is kept. Pairing Chrome exchanges the code for a scoped reader token, replacing the previous reader. The extension restricts observatory messages to the signed-in WhatsApp Web top frame. SQL validates identity, List, time, and deduplicates using chat key, timestamp and text. A heartbeat while the WhatsApp Web sidebar is open is checked by a once-per-minute database job, which writes an inbox alert after 30 minutes of silence.

Send uses the existing owner session and same-origin checks. Opening a prefilled `wa.me` chat records the owner's handoff. The owner taps Send in WhatsApp. For a chat with an opaque WhatsApp address, the owner can add the contact's WhatsApp number in Messages. An observed outgoing match can mark a handoff completed. Cloud sending and provider webhook ingress are parked.

Import history stays in the original private records and personal sheets. The reader uses an independent source and starts reading from the next minute after pairing. There is no account migration or WhatsApp provider credential in the extension.

Run `node --test integrations/whatsapp-assistant/phase1.test.mjs` for no-send fixtures.
