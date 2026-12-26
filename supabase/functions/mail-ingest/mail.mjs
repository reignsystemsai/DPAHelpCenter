// Reads one message from Forward Email's webhook. The inbox comes from the address it was delivered to, never from the message itself.
const BOXES = {
  "info@dpahelpcenter.com": "dpa", "douglas@dpahelpcenter.com": "dpa",
  "info@fthomebuyers.com": "ft",
  // LeadLeve's mail is hosted elsewhere and sends its copy to this address.
  "info@leadleve.com": "leadleve", "leadleve@dpahelpcenter.com": "leadleve",
};
const OURS = /@(?:[\w-]+\.)*(?:dpahelpcenter|leadleve|fthomebuyers)\.com$/i;
const ROBOT = /(?:no-?_?reply|do-?not-?reply|notifications?|mailer|daemon|alerts?|newsletter|updates?|voicemail)[^@]*@|@(?:[\w-]+\.)*docusign\.net$/i;
const SECRET = /\b(?:verification|access|security|log-?in|sign-?in|authentication|one-?time|temporary)\s+(?:pass)?(?:code|word)\b|\bpassword\b|\bpasscode\b|\byour code is\b/i;
const text = (v) => typeof v === "string" ? v.replaceAll("\u0000", "") : "";

export function plain(html) {
  return text(html).replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(?:p|div|tr|h\d|li)>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&");
}
const tidy = (v) => v.replace(/[\u034f\u200b-\u200f\u00ad\ufeff]/g, "").replace(/[ \t]+/g, " ").replace(/ *\r?\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();

export async function readMail(input, now = Date.now()) {
  const to = [input?.recipients, input?.session?.recipient].flat().map((v) => text(v).trim().toLowerCase()).find((v) => BOXES[v]);
  if (!to) return { skip: "address" };
  const heads = Object.fromEntries((Array.isArray(input.headerLines) ? input.headerLines : []).filter((h) => h && typeof h.key === "string")
    .map((h) => [h.key.toLowerCase(), text(h.line).replace(/^[^:]*:\s*/, "").replace(/\s+/g, " ")]));
  const from = input.from?.value?.[0] ?? {}, email = text(from.address).toLowerCase().slice(0, 320);
  const subject = (text(input.subject) || heads.subject || "(no subject)").slice(0, 500);
  const body = tidy(text(input.text) || plain(input.html)).slice(0, 20000);
  const robot = !email || ROBOT.test(email) || OURS.test(email) || !!heads["list-unsubscribe"] || /bulk|list/i.test(heads.precedence ?? "") ||
    /^auto-(?:generated|replied)/i.test(heads["auto-submitted"] ?? "");
  // Automatic password and one-time-code emails are never saved here. A person asking about a password is kept.
  if (robot && SECRET.test(subject + " " + body)) return { skip: "code" };
  const sent = Date.parse(input.date), at = Number.isFinite(sent) && sent <= now ? sent : now;
  const mid = (text(input.messageId) || heads["message-id"] || [email, at, subject].join(" ")).slice(0, 500);
  // A reply names the first message of its conversation, which keeps the whole conversation together.
  const root = /<[^<>\s]+>/.exec(heads.references ?? "")?.[0] ?? /<[^<>\s]+>/.exec(heads["in-reply-to"] ?? "")?.[0] ?? mid;
  const box = BOXES[to], hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(box + root));
  return {
    p_thread: [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join(""),
    p_box: box, p_subject: subject, p_needs: !robot,
    p_message: { mid, name: text(from.name).slice(0, 200), email, at: new Date(at).toISOString(), mine: false, body,
      files: /^multipart\/mixed/i.test(heads["content-type"] ?? "") ? ["open in Gmail to see it"] : [] },
  };
}
