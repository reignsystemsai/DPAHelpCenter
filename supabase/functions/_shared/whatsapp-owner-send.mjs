const provider = "https://api.ycloud.com/v2/whatsapp/messages/sendDirectly";
const digits = (value) => typeof value === "string" && /^\+?[1-9][0-9]{7,14}$/.test(value) ? value.replace(/^\+/, "") : null;
export const specialLabel = /\bspecial\s*[12]\b/iu;

export async function sendOnOwnerTap(tap, { key, number, reserve, finish, transport = fetch, now = Date.now }) {
  const sender = digits(number);
  const reservation = await reserve(Boolean(key && sender));
  if (reservation.status === "handoff") {
    return { status: "handoff", phone: reservation.phone, text: reservation.text };
  }
  if (reservation.status !== "reserved") return { status: reservation.status };

  let status = "uncertain";
  let providerId = null;
  const validWindow = Date.parse(reservation.closes_at) > now();
  if (!validWindow) {
    status = "closed_window";
  } else if (!key || !sender || !digits(reservation.phone) || typeof reservation.text !== "string" || specialLabel.test(reservation.text)) {
    status = "failed";
  } else {
    try {
      const response = await transport(provider, {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json", "X-API-Key": key },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          from: "+" + sender,
          to: "+" + digits(reservation.phone),
          type: "text",
          text: { body: reservation.text, preview_url: false },
          externalId: tap,
        }),
      });
      const receipt = await response.json().catch(() => null);
      const apiError = receipt?.error?.whatsappApiError;
      if (!response.ok && response.status < 500 && Number(apiError?.code) === 131047) {
        status = "closed_window";
      } else if (response.ok && typeof receipt?.id === "string" && receipt.id.length <= 500 &&
          receipt.id && digits(receipt.to) === digits(reservation.phone) &&
          digits(receipt.from) === sender && receipt.status !== "failed") {
        status = "submitted";
        providerId = receipt.id;
      } else if (response.ok && receipt?.status === "failed" || [400, 401, 403, 404, 422, 429].includes(response.status)) {
        status = "failed";
      }
    } catch { /* An ambiguous provider outcome stays blocked for this draft. */ }
  }
  const saved = await finish(status, providerId).catch(() => false);
  if (!saved) return { status: "uncertain" };
  if (status === "closed_window") return { status: "handoff", phone: reservation.phone, text: reservation.text };
  return { status };
}
