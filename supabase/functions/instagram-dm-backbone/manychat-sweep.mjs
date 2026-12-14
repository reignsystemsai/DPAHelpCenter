import { instagramCardBlock } from "./manychat.mjs";

const manyChat = "https://api.manychat.com/fb/sending/";

export function buildDelivery({ apiKey, nativeFlows, pausedOrAssigned, send = fetch }) {
  return async (event, response) => {
    // The provider's flags may have changed since the PREPHUB snapshot.
    // A missing or stale provider status never permits a background message.
    if (!apiKey || await pausedOrAssigned(event.contact) !== false) return "skipped";
    const subscriberId = Number(event.contact);
    if (!Number.isSafeInteger(subscriberId) || subscriberId <= 0) return "skipped";

    const needsNative = response.action === "native" || response.next_stage || response.bubble?.replies?.length;
    const target = needsNative && nativeFlows[response.route ?? `nudge:${response.stage}`];
    if (needsNative && !/^content[0-9A-Za-z_]+$/.test(target ?? "")) return "skipped";
    if (!needsNative && !response.bubble?.text) return "skipped";
    const data = needsNative ? { flow_ns: target } : { data: instagramCardBlock(response.bubble) };
    const receipt = await send(manyChat + (needsNative ? "sendFlow" : "sendContent"), {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ subscriber_id: subscriberId, ...data }),
      signal: AbortSignal.timeout(7000),
    });
    if (!receipt.ok) return "uncertain";
    const result = await receipt.json();
    return result.status === "success" ? "accepted" : "uncertain";
  };
}
