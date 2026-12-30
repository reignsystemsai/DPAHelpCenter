// One email the owner writes in the Manager. Plain typing in, a clean company email out.
import { SPECIALIST_CARD, SPECIALIST_TEXT, COMPANY_LEGAL, COMPANY_LICENSE } from "../../../manager/specialist-signature.mjs";
export const FROM = "DPA Help Center <info@dpahelpcenter.com>";
const safe = (v) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Lines starting "1. " become a spaced list, blank lines start a new paragraph.
export function letterHtml(text) {
  const out = []; let para = [], items = [], start = 1;
  const endPara = () => { if (para.length) out.push('<p style="margin:0 0 20px">' + para.map(safe).join("<br>") + "</p>"); para = []; };
  const endList = () => { if (items.length) out.push('<ol start="' + start + '" style="margin:0 0 24px;padding-left:28px">' + items.map((i) => '<li style="margin:0 0 14px;padding-left:6px">' + safe(i) + "</li>").join("") + "</ol>"); items = []; };
  for (const line of text.trim().split(/\r?\n/)) {
    const item = /^\s*(\d{1,3})\.\s+(\S.*)$/.exec(line);
    if (item) { endPara(); if (!items.length) start = Number(item[1]); items.push(item[2]); }
    else if (!line.trim()) endPara();
    else { endList(); para.push(line); }
  }
  endPara(); endList();
  return '<div style="max-width:640px;color:#021124;font:16px/1.6 Inter,Arial,sans-serif">' + out.join("") + SPECIALIST_CARD +
    '<p style="margin:22px 0 0;font-size:12px;color:#5A6478">' + COMPANY_LEGAL + "<br>" + COMPANY_LICENSE + "</p></div>";
}
export const letterText = (text) => text.trim() + "\n\n" + SPECIALIST_TEXT + "\n\n" + COMPANY_LEGAL + "\n" + COMPANY_LICENSE;
export const isEmail = (v) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i.test(v) && v.length <= 254;
export const replySubject = (s) => /^re:/i.test(s) ? s : "Re: " + s;

// Who a reply goes to and which conversation it belongs to always come from the saved email, never from the page.
export function replyTo(thread) {
  if (!thread || thread.box !== "dpa") return null;
  const last = (thread.messages || []).filter((m) => !m.mine).at(-1);
  if (!last || !isEmail(last.email || "")) return null;
  const ids = (thread.messages || []).map((m) => m.mid).filter((m) => /^<[^<>\s]+>$/.test(m || ""));
  const refs = [...new Set([ids[0], ...ids.slice(-9)])].filter(Boolean);
  return { to: last.email, name: last.name || "", subject: replySubject(thread.subject), headers: refs.length ? { "In-Reply-To": refs.at(-1), References: refs.join(" ") } : {} };
}
// Same rule mail-ingest uses, so an answer to a new email lands in the same conversation.
export async function threadId(box, root) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(box + root));
  return [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}
