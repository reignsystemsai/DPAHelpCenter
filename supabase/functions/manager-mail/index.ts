// Sends the owner's own emails from info@dpahelpcenter.com and keeps them in the Manager's DPA Help Center inbox. Needs migration 20261230345517.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { FROM, isEmail, letterHtml, letterText, replyTo, threadId } from "./letter.mjs";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const say = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return say({ error: "Method not allowed" }, 405);
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return say({ error: "Please sign in again." }, 401);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: bad } = await db.auth.getUser(token);
  if (bad || !auth.user) return say({ error: "Please sign in again." }, 401);
  const { data: member } = await db.from("manager_members").select("role").eq("user_id", auth.user.id).eq("active", true).maybeSingle();
  if (member?.role !== "owner") return say({ error: "Only the owner can send from this inbox." }, 403);

  const body = await request.json().catch(() => ({}));
  const id = clean(body.request_id, 40).toLowerCase(), text = clean(body.text, 20000);
  if (!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id)) return say({ error: "Please refresh the page and try again." }, 400);
  if (!text) return say({ error: "Write a message first." }, 400);

  let to = "", name = "", subject = "", thread = "", extra: Record<string, string> = {};
  if (body.thread) {
    thread = clean(body.thread, 64);
    const found = await db.rpc("mail_thread_for_reply", { p_id: thread });
    if (found.error) return say({ error: "That email could not be opened. Try again." }, 503);
    const reply = replyTo(found.data);
    if (!reply) return say({ error: "This email can't be answered from here." }, 409);
    ({ to, name, subject, headers: extra } = reply);
  } else {
    to = clean(body.to, 254).toLowerCase(); subject = clean(body.subject, 200).replace(/\s+/g, " ");
    if (!isEmail(to)) return say({ error: "Check the email address." }, 400);
    if (!subject) return say({ error: "Add a subject." }, 400);
    const root = `<${id}@dpahelpcenter.com>`;
    thread = await threadId("dpa", root); extra = { References: root };
  }

  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return say({ error: "Email sending is not set up." }, 503);
  // The same request sent twice is only delivered once.
  const sent = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": "manager-mail/" + id },
    body: JSON.stringify({ from: FROM, to: [to], subject, text: letterText(text), html: letterHtml(text), headers: extra, tags: [{ name: "email_type", value: "manager_mail" }] }),
  }).catch(() => null);
  if (!sent) return say({ error: "The email service didn't answer. Press Send again; it won't go out twice." }, 502);
  const mail = await sent.json().catch(() => ({}));
  if (!sent.ok) { console.error("manager-mail", sent.status, clean(mail.message, 300)); return say({ error: clean(mail.message, 300) || "The email could not be sent." }, 502); }

  const kept = await db.rpc("mail_sent", { p_thread: thread, p_subject: subject, p_to: to, p_name: name,
    p_message: { mid: "resend:" + clean(mail.id, 100), name: "DPA Help Center", email: "info@dpahelpcenter.com", at: new Date().toISOString(), mine: true, body: text, files: [] } });
  if (kept.error) console.error("mail_sent", kept.error.code);
  return say({ ok: true, to, thread, saved: !kept.error });
});
