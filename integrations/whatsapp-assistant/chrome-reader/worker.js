const endpoint = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/ingest-message";
const isKey = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });

async function call(body, token) {
  const response = await fetch(endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json", ...(token ? { "x-wa-reader-key": token } : {}) },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

async function respond(message, sender) {
  const ownerExtension = typeof sender.url === "string" && sender.url === chrome.runtime.getURL("popup.html");
  const webTab = sender.frameId === 0 && typeof sender.url === "string" &&
    new URL(sender.url).origin === "https://web.whatsapp.com" && Number.isInteger(sender.tab?.id);
  if (message?.action === "pair" && ownerExtension && isKey(message.code)) {
    const { status, data } = await call({ action: "pair", code: message.code });
    if (status !== 200 || !isKey(data.token)) return { ok: false };
    await chrome.storage.local.set({ waReaderToken: data.token, waReaderStart: data.start_at });
    await chrome.storage.local.remove("waReaderLastSeen");
    return { ok: true };
  }
  if (message?.action === "status" && (webTab || ownerExtension)) {
    const saved = await chrome.storage.local.get(["waReaderStart","waReaderLastSeen"]);
    return { start: saved.waReaderStart ?? null, last: saved.waReaderLastSeen ?? null };
  }
  if (message?.action === "observe" && webTab && Array.isArray(message.events) && message.events.length <= 20) {
    const { waReaderToken: token } = await chrome.storage.local.get("waReaderToken");
    if (!isKey(token)) return { ok: false, paired: false };
    const { status } = await call({ action: "observe", events: message.events }, token);
    if (status === 401) {
      const current = await chrome.storage.local.get("waReaderToken");
      if (current.waReaderToken === token) await chrome.storage.local.remove(["waReaderToken","waReaderStart","waReaderLastSeen"]);
      return { ok: false, paired: false };
    }
    if (status === 200) await chrome.storage.local.set({ waReaderLastSeen: Date.now() });
    return { ok: status === 200, paired: true };
  }
  return { ok: false };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  respond(message, sender).then(reply).catch(() => reply({ ok: false }));
  return true;
});
