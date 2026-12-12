import { escapeDpaEmail, renderDpaEmail } from "../../manager/dpa-email-brand.mjs";
import { webinarLabel } from "../../manager/prephub-webinar-schedule.mjs";
import { liveText, renderLivePiece } from "./templates.mjs";

const hour = 60 * 60 * 1000;

export function planLiveDelivery({ event, registeredAt, smsOptIn, recordingReadyAt }) {
  if (!Number.isFinite(event) || !Number.isFinite(registeredAt) || registeredAt >= event) return [];

  const milestones = [
    { kind: "confirmed", at: registeredAt, expiresAt: event },
    { kind: "1d", at: event - 24 * hour, expiresAt: event - hour },
    { kind: "1h", at: event - hour, expiresAt: event },
    { kind: "start", at: event, expiresAt: event + 10 * 60 * 1000 },
  ].filter(({ at }) => at >= registeredAt);

  if (Number.isFinite(recordingReadyAt) && recordingReadyAt >= event) {
    milestones.push({ kind: "replay", at: recordingReadyAt, expiresAt: null });
  }

  return milestones.flatMap(milestone => [
    { ...milestone, channel: "email" },
    ...(smsOptIn === true ? [{ ...milestone, channel: "sms" }] : []),
  ]);
}

export function renderLiveDelivery({ kind, channel }, details) {
  const { event, first, join, replay } = details;
  const destination = kind === "replay" ? replay : join;
  if (!destination) throw new Error("PREPHUB Live delivery link is unavailable");

  if (channel === "sms") return { text: liveText(kind, event, join, replay) };
  if (kind === "confirmed") return renderLivePiece("confirmation", details);

  const messages = {
    "1d": ["Tomorrow: PREPHUB Live with Doug", `We go live ${webinarLabel(event)}. Bring a question about getting ready to buy your first home.`],
    "1h": ["In one hour: PREPHUB Live with Doug", "We go live in one hour. Use your join link when you're ready."],
    start: ["PREPHUB Live is starting", "Join Doug now for PREPHUB Live."],
    replay: ["Your PREPHUB Live replay is ready", "The recording is ready. Watch the session or revisit a question at your own pace."],
  };
  const [subject, copy] = messages[kind];
  const html = renderDpaEmail({
    title: subject,
    eyebrow: "PREPHUB LIVE",
    bodyHtml: `<p>Hi ${escapeDpaEmail(first || "there")},</p><p>${escapeDpaEmail(copy)}</p>`,
    actions: [{ label: kind === "replay" ? "Watch the replay" : "Join PREPHUB Live", url: destination }],
    address: details.address,
    unsubscribeUrl: details.unsubscribe,
  });
  return { subject, html };
}
