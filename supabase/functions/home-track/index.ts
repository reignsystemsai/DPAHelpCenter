// From a finished application to the keys. Who gets what, and when, is decided in the database (20261230260000_home_track.sql).
// The pre-approval is the owner's: he fills in the letter and finalizes it, and only then does it get a signature and does anything go out.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import * as PDF from "npm:pdf-lib@1.17.1";
import fontkit from "npm:@pdf-lib/fontkit@1.1.1";
import { letterPdf, readLetter } from "./letter-pdf.mjs";
import { STAFF, trackLetter, trackText } from "../../../manager/home-track.mjs";
import { spaceText } from "../../../manager/text-spacing.mjs";
import { renderTrackEmail } from "./email.mjs";
import { application, shortBook } from "../_shared/dpa-journey.ts";
import { ask } from "../daisy-texts/brain.mjs";
import { readHold } from "./reader.mjs";
import { prephubEntry } from "../_shared/prephub-entry.ts";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";

const env = (k: string) => (Deno.env.get(k) || "").trim(), SITE = "https://www.dpahelpcenter.com", BUCKET = "ft-documents", MAX = 8 * 1024 * 1024;
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
const rpc = async (name: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(name, args); if (error) throw Error(name + ": " + error.message); return data as any; };
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const uuid = (v: unknown) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(v || ""));
const base64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };

// Where they meet the realtor. Only when there are real times to pick; otherwise the realtor calls them.
async function meet(x: any) {
  if (!x.in_house || !x.approved) return "";
  try {
    let p = (await db.from("dpa_ready_people").select("token").eq("lead_id", x.lead).limit(1).maybeSingle()).data as any;
    if (!p) { const token = [...crypto.getRandomValues(new Uint8Array(7))].map((n) => n.toString(16).padStart(2, "0")).join(""), { error } = await db.from("dpa_ready_people").insert({ token, lead_id: x.lead, first_name: x.first, phone: x.phone, email: x.email, state: "FL", can_call: false, can_text: !!x.texts, can_email: !!x.emails }); if (error) throw Error(error.message); p = { token }; }
    const r = await fetch(env("SUPABASE_URL") + "/functions/v1/starbucks-meeting", { method: "POST", signal: AbortSignal.timeout(20000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "get", token: p.token }) }), j = await r.json().catch(() => ({}));
    return r.ok && j.slots?.length && j.stores?.length ? "dpahelpcenter.com/meet/#" + p.token : "";
  } catch (e) { console.error("home-track meet", (e as Error).message); return ""; }
}
async function links(x: any) {
  if (x.early) return { ...x, app: await application(db, x.lead) }; // the application is not in yet
  const has = (await db.from("ft_clients").select("id").eq("lead_id", x.lead).eq("sample", false).limit(1)).data?.length;
  return { ...x, book: await shortBook(db, x.lead, "FL"), docs: "dpahelpcenter.com/papers?" + x.client_token, home: has ? "dpahelpcenter.com/my-home?" + x.client_token : "", called: "dpahelpcenter.com/called?" + x.realtor_token, meet: ["approved", "meet2"].includes(x.touch) ? await meet(x) : "" };
}
async function text(phone: string, words: string) {
  const cfg = await rpc("prephub_sms_config"), sid = String(cfg?.account || env("TWILIO_ACCOUNT_SID")).trim(), svc = String(env("TWILIO_MESSAGING_SERVICE_SID") || cfg?.service || "").trim(), body = spaceText(words);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(12000), headers: { Authorization: "Basic " + btoa(`${sid}:${env("TWILIO_AUTH_TOKEN")}`), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ To: "+1" + phone, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: body }) });
  const o = await r.json().catch(() => ({})); if (!r.ok || !o.sid) throw Error("text refused " + (o.code || r.status)); return { id: o.sid as string, subject: "Text", body };
}
async function email(x: any) {
  const publisher = await dpaEmailPublisher(db, x.email), m = renderTrackEmail(trackLetter(x.touch, x, x.data), publisher); let attachments;
  if (x.touch === "approved") { const { data, error } = await db.storage.from(BUCKET).download(x.letter); if (error) throw Error("letter: " + error.message); attachments = [{ filename: x.letter_name, content: base64(new Uint8Array(await data.arrayBuffer())) }]; }
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(20000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + env("RESEND_API_KEY"), "Idempotency-Key": "home-track-" + x.id },
    body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [x.email], reply_to: "info@dpahelpcenter.com", subject: m.subject, html: m.html, text: m.text, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl), ...(attachments ? { attachments } : {}) }) });
  const o = await r.json().catch(() => ({})); if (!r.ok || !o.id) throw Error("email refused " + r.status); return { id: o.id as string, subject: m.subject, body: m.body };
}
async function send(ids: unknown[]) {
  const out: Record<string, string> = {};
  for (const id of ids.filter(uuid).slice(0, 8)) {
    const j = await rpc("home_job", { p_id: id }); if (!j) continue; // a call that is now ringing, already sent, or no longer the right thing
    const o = await (async () => { const x = await links(j); if (j.who !== "client") return await text(j.who === "owner" ? x.owner : x.realtor_phone, (STAFF as any)[j.who][j.touch](x, j.data)); return j.channel === "sms" ? await text(x.phone, trackText(j.touch, x, j.data).body) : await email(x); })().catch((e) => { console.error("home-track", j.touch, j.who, j.channel, (e as Error).message); return null; });
    await rpc("home_result", { p_id: id, p_status: o ? "sent" : "failed", p_provider: o?.id ?? null, p_subject: o?.subject ?? null, p_words: o?.body ?? null }); out[j.channel] = o ? "sent" : "failed";
  }
  return out;
}
// A client who texts what they are waiting on and when to check back goes on hold until then.
async function read(ids: unknown[]) {
  const key = env("OPENAI_API_KEY"), model = env("DAISY_TEXT_MODEL") || env("DAISY_AGENT_MODEL") || "gpt-6.1-sol", out: Record<string, number> = { read: 0, held: 0 }; if (!key) return out;
  for (const id of ids.filter(uuid).slice(0, 4)) {
    try { const m = await rpc("home_read", { p_id: id }); if (!m?.text) continue; out.read++; const h = await readHold({ ask, key, model, text: m.text, asked: m.asked, today: m.today }); if (!h) continue;
      const o = await rpc("home_read_hold", { p_id: id, p_reason: h.reason, p_until: h.until }); if (o?.ids) { out.held++; await send(o.ids); } } catch (e) { console.error("home-track read", (e as Error).message); }
  }
  return out;
}
// ---- The Manager's side. Only someone signed in to the Manager gets here, and only the owner can send a pre-approval.
async function manager(req: Request) {
  const { data } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")); if (!data?.user) return null;
  return (await db.from("manager_members").select("role").eq("user_id", data.user.id).eq("active", true).maybeSingle()).data as any;
}
const KIND = (b: Uint8Array) => b[0] === 37 && b[1] === 80 && b[2] === 68 && b[3] === 70 ? "application/pdf" : b[0] === 137 && b[1] === 80 ? "image/png" : b[0] === 255 && b[1] === 216 ? "image/jpeg" : "";
async function letter(req: Request, q: URLSearchParams) {
  const lead = q.get("lead"), until = q.get("until") || "", b = new Uint8Array(await req.arrayBuffer()), type = KIND(b);
  if (!uuid(lead)) return { error: "Pick a client first." }; if (!type || b.length > MAX) return { error: "Choose a PDF, JPG or PNG up to 8 MB." }; if (!/^\d{4}-\d\d-\d\d$/.test(until) || Date.parse(until) < Date.now()) return { error: "Add the date the letter is good until." };
  const ext = ({ "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" } as any)[type], path = `approval/${lead}/${crypto.randomUUID()}.${ext}`, up = await db.storage.from(BUCKET).upload(path, b, { contentType: type }); if (up.error) throw Error(up.error.message);
  await rpc("home_letter", { p_lead: lead, p_path: path, p_name: "Pre-approval letter." + ext, p_type: type, p_size: b.length, p_until: until }); return { ok: true };
}
// The DPA Help Center letter. Looking at it never saves or signs anything. Finalizing signs it, files it and, the first time, sends the congratulations.
const SIGNATURE = "approval/signature/owner", today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const signature = async () => { const { data, error } = await db.storage.from(BUCKET).download(SIGNATURE); return error || !data ? null : new Uint8Array(await data.arrayBuffer()); };
async function saveSignature(req: Request) {
  const b = new Uint8Array(await req.arrayBuffer()), type = KIND(b); if (!["image/png", "image/jpeg"].includes(type) || b.length > 2 * 1024 * 1024) return { error: "Choose a JPG or PNG picture of your signature." };
  const up = await db.storage.from(BUCKET).upload(SIGNATURE, b, { contentType: type, upsert: true }); if (up.error) throw Error(up.error.message); return { ok: true };
}
async function finalize(lead: string, x: unknown) {
  const d = readLetter(x, today()) as any; if (d.error) return { error: d.error }; const sig = await signature(); if (!sig) return { error: "Add your signature first." };
  const form = await rpc("home_letter_form", { p_lead: lead }); if (!form) return { error: "We couldn’t find that client." };
  const full = { ...d, issued: today(), no: today().slice(2).replace(/-/g, "") + "-" + [...crypto.getRandomValues(new Uint8Array(4))].map((n) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[n % 32]).join("") };
  const pdf = await letterPdf(PDF, fontkit, full, sig), path = `approval/${lead}/${crypto.randomUUID()}.pdf`, up = await db.storage.from(BUCKET).upload(path, pdf, { contentType: "application/pdf" }); if (up.error) throw Error(up.error.message);
  await rpc("home_letter_final", { p_lead: lead, p_path: path, p_name: "Pre-approval letter.pdf", p_size: pdf.length, p_until: d.until, p_letter: full });
  if (form.live) return { replaced: true }; const o = await rpc("home_approve", { p_lead: lead }); if (o?.error) return o; return { sent: await send(o.ids || []), texts: o.texts, emails: o.emails };
}
Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "", h: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin", ...([SITE, "https://dpahelpcenter.com"].includes(origin) ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization,apikey,content-type", "Access-Control-Allow-Methods": "POST,OPTIONS" } : {}) };
  const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h }); if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  try {
    const q = new URL(req.url).searchParams;
    if (q.get("action") === "letter") { if ((await manager(req))?.role !== "owner") return reply({ error: "Only the owner can add a pre-approval." }, 403); const o = await letter(req, q) as any; return reply(o, o.error ? 400 : 200); }
    if (q.get("action") === "signature") { if ((await manager(req))?.role !== "owner") return reply({ error: "Only the owner can add a signature." }, 403); const o = await saveSignature(req) as any; return reply(o, o.error ? 400 : 200); }
    const b = await req.json().catch(() => ({}));
    if (b.action === "read") return same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret") || "")) ? reply(await read(Array.isArray(b.ids) ? b.ids : [])) : reply({ error: "locked" }, 401);
    if (b.action === "send") return same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret") || "")) ? reply(await send(Array.isArray(b.ids) ? b.ids : [])) : reply({ error: "locked" }, 401);
    if (b.action === "letter_form" || b.action === "letter_look" || b.action === "finalize") {
      if ((await manager(req))?.role !== "owner") return reply({ error: "Only the owner can do this." }, 403); if (!uuid(b.lead)) return reply({ error: "Pick a client first." }, 400);
      if (b.action === "letter_form") return reply({ ...(await rpc("home_letter_form", { p_lead: b.lead }) || {}), signature: !!(await signature()) });
      if (b.action === "letter_look") { const d = readLetter(b.letter, today()) as any; return d.error ? reply(d, 400) : reply({ pdf: base64(await letterPdf(PDF, fontkit, { ...d, issued: today() })) }); }
      const o = await finalize(b.lead, b.letter) as any; return reply(o, o.error ? 409 : 200);
    }
    if (b.action === "approve" || b.action === "not_yet" || b.action === "see_letter") {
      if ((await manager(req))?.role !== "owner") return reply({ error: "Only the owner can do this." }, 403); if (!uuid(b.lead)) return reply({ error: "Pick a client first." }, 400);
      if (b.action === "see_letter") { const f = (await rpc("home_letter_path", { p_lead: b.lead })) as string; if (!f) return reply({ error: "There's no letter yet." }, 404); const s = await db.storage.from(BUCKET).createSignedUrl(f, 300); if (s.error) throw Error(s.error.message); return reply({ url: s.data.signedUrl }); }
      const o = b.action === "approve" ? await rpc("home_approve", { p_lead: b.lead }) : await rpc("home_not_yet", { p_lead: b.lead, p_area: b.area }); if (o?.error) return reply(o, 409);
      return reply(b.action === "approve" ? { sent: await send(o.ids || []), texts: o.texts, emails: o.emails } : { ok: true });
    }
    // ---- Links in the texts.
    const gone = () => reply({ error: "This link has expired. Text us at (689) 268-1400 and we'll send a new one." }, 404);
    if (b.action === "papers" || b.action === "my-home") {
      const o = await rpc("home_open", { p_token: String(b.token || "") }); if (!o) return gone();
      if (b.action === "papers") { const u = new URL(await prephubEntry(db, o.lead)); u.searchParams.set("view", "documents"); return reply({ url: u.href }); }
      return o.client ? reply({ url: `${SITE}/deal/?k=${o.client.id.replace(/-/g, "")}${(await sha(`deal:${o.client.id}:${o.client.turn}:${env("SUPABASE_SERVICE_ROLE_KEY")}`)).slice(0, 32)}` }) : gone();
    }
    if (b.action === "called") { const o = await rpc("home_called", { p_token: String(b.token || ""), p_yes: b.yes === true }); return o ? reply(o) : gone(); }
    return reply({ error: "Unknown action." }, 400);
  } catch (e) { console.error("home-track", (e as Error).message); return reply({ error: "Something went wrong. Please try again." }, 500); }
});
