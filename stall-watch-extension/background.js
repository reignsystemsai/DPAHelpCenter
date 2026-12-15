const endpoint = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/stall-watch";
let queue = Promise.resolve();

function serial(action) {
  const result = queue.then(action);
  queue = result.catch(() => {});
  return result;
}

async function deliver() {
  const { stallWatchKey, outbox = [] } = await chrome.storage.local.get(["stallWatchKey", "outbox"]);
  if (!stallWatchKey || !outbox.length) return;
  while (outbox.length) {
    try {
      const response = await fetch(endpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
        headers: { authorization: "Bearer " + stallWatchKey, "content-type": "application/json" },
        body: JSON.stringify(outbox[0]),
      });
      if (response.status === 401) {
        await chrome.storage.local.set({ lastStatus: "The endpoint rejected the access key." });
        return;
      }
      if (!response.ok && response.status !== 400 && response.status !== 413) throw new Error();
      if (!response.ok) {
        await chrome.storage.local.set({ lastStatus: "The endpoint rejected an event." });
      } else {
        await chrome.storage.local.set({ lastStatus: "Last event accepted at " + new Date().toLocaleTimeString() + "." });
      }
      outbox.shift();
      await chrome.storage.local.set({ outbox });
    } catch {
      await chrome.storage.local.set({ lastStatus: "Delivery pending. The extension will retry." });
      return;
    }
  }
}

async function enqueue(payload) {
  const { stallWatchKey, outbox = [] } = await chrome.storage.local.get(["stallWatchKey", "outbox"]);
  if (!stallWatchKey || outbox.length >= 200) return { queued: false };
  // A retry sequence that could not reach the backend must not send an outdated escalation.
  const closed = payload.event === "stall_cleared";
  const pending = closed ? outbox.filter((item) => item.url !== payload.url ||
    item.type !== payload.type || !item.escalate) : outbox;
  pending.push(payload);
  await chrome.storage.local.set({ outbox: pending });
  return { queued: true };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.frameId !== 0 || !sender.tab || !["https://chatgpt.com", "https://claude.ai"].includes(sender.origin) ||
      message?.kind !== "stall-event" || !message.payload) return false;
  serial(() => enqueue(message.payload)).then((result) => {
    respond(result);
    if (result.queued) void serial(deliver);
  }, () => respond({ queued: false }));
  return true;
});

chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
chrome.alarms.create("send-stall-events", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "send-stall-events") void serial(deliver);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.stallWatchKey) void serial(deliver);
});
