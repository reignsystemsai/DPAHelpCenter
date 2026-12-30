// What Daisy can do during a credit, income or tax call. Runs inside the welcome-call function, which owns her phone line.
import { heardTime } from "../heard-time.mjs";
import { callbackText } from "../callback-text.mjs";
import { prephubEntry } from "../../_shared/prephub-entry.ts";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../../_shared/dpa-email-publisher.ts";
import { linkText, pageEmail, PAGES } from "../../prep-call/words.mjs";

type Kit = { db: any; rpc: (name: string, args?: Record<string, unknown>) => Promise<any>; act: (id: string, action: string, p?: unknown) => Promise<any>; sendText: (phone: string, words: string) => Promise<{ status: string; sid: string | null; body: string }> };
export async function prepTools({ db, rpc, act, sendText }: Kit, id: string, name: string, args: any) {
  const go = (action: string, p: unknown = {}) => rpc("prep_tool", { p_id: id, p_action: action, p });
  // A text when they said yes to texts, otherwise an email. She only says it was sent when it was.
  async function sendLink(page: string) {
    const g = (PAGES as any)[page]; if (!g) return { sent: false };
    const to = await rpc("prep_reach", { p_id: id }); if (!to) return { sent: false };
    if (to.practice) return { sent: true, how: to.phone ? "text" : "email" };
    const plain = g.url || `https://www.dpahelpcenter.com/prephub/?view=${g.view}`;
    if (to.phone) {
      const o = await sendText(to.phone, linkText({ name: to.first, page, url: plain.replace("https://www.", "") }));
      await go("sent", { channel: "sms", key: page, subject: g.button, body: o.body, status: o.status, provider: o.sid }).catch(() => {});
      if (o.status === "sent") return { sent: true, how: "text" };
    }
    if (!to.email) return { sent: false };
    let url = plain;
    if (g.view && to.lead) { const u = new URL(await prephubEntry(db, to.lead)); u.searchParams.set("view", g.view); url = u.href; } // signed in, straight to the page
    const publisher = await dpaEmailPublisher(db, to.email), m = pageEmail({ ...publisher, firstName: to.first, page, url } as any);
    const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(9000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Idempotency-Key": `prep-call-${id}-${page}` },
      body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [to.email], reply_to: "info@dpahelpcenter.com", subject: m.subject, html: m.html, text: m.text, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl), tags: [{ name: "email_type", value: "dpa_prep_call_link" }] }) });
    const j = await r.json().catch(() => ({})), sent = r.ok && !!j.id;
    await go("sent", { channel: "email", key: page, subject: m.subject, body: g.say, status: sent ? "sent" : "failed", provider: j.id || null }).catch(() => {});
    return sent ? { sent: true, how: "email" } : { sent: false };
  }
  if (name === "save_answers") return await go("answers", args || {});
  if (name === "send_page_link") return await sendLink(String(args?.page || "")).catch((e) => { console.error("prep-call link", (e as Error).message); return { sent: false }; });
  if (name === "credit_referral") return await go("tank");
  if (name === "tax_help") return await go("tax_help");
  if (name === "move_to_dpa_ready") return await go("ready");
  if (name === "book_specialist") return await go("book", { slot: args?.slot });
  if (name === "save_follow_up") return await go("follow", { when: heardTime(args?.when, args?.said) });
  if (name === "save_call_notes") return await go("note", { note: args?.note });
  if (name === "end") { // after the call: close the booking, and confirm the check-in by text
    const r = await go("end"); if (!r?.follow_at || r.practice) return;
    const to = await rpc("prep_reach", { p_id: id }); if (!to?.phone) return;
    const o = await sendText(to.phone, callbackText({ name: to.first, at: r.follow_at }));
    await go("sent", { channel: "sms", key: "follow_up", subject: "Check-in call confirmation", body: o.body, status: o.status, provider: o.sid });
    return;
  }
  void act; return null; // everything else is shared with her other calls
}
