// Daisy on the call journey: she works each DPA Ready person with the scripts and rhythm on the Manager's Scripts page.
// Its own function, tables, switches and phone route. It shares no script or prompt with the older calling system.
// Nothing goes out unless its switch is on in daisy_journey_settings: calls, texts and emails each have their own.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { prephubEntry } from "../_shared/prephub-entry.ts";
import { signedOptOut } from "../_shared/webinar-email.ts";
import { fill, next, open, words } from "./plan.mjs";
import { brief, closings, KIND, tools } from "./brief.mjs";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
const SITE = "https://www.dpahelpcenter.com", VOICE = "https://helux-ai-workforce.onrender.com/api/v1/journey", TZ = "America/New_York";
const take = (r: any) => { if (r.error) throw Error(r.error.message); return r.data; };
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...o }).format(new Date(iso));
const spoken = (iso: string) => `${fmt(iso, { weekday: "long", month: "long", day: "numeric" })} at ${fmt(iso, { hour: "numeric", minute: "2-digit" }).replace(":00", "")} Eastern`;

const settings = async () => take(await db.from("daisy_journey_settings").select("*").eq("id", true).single());
const people = async (lead?: string) => (take(await db.rpc("daisy_journey_people", { p_lead: lead ?? null })) || []) as any[];
const edits = async () => Object.fromEntries((take(await db.from("daisy_journey_edits").select("field,words")) || []).map((e: any) => [e.field, e.words]));
const record = async (lead_id: string, channel: string, subject: string, summary: string, status: string, provider: string, provider_message_id: string | null, metadata: any = {}) =>
  take(await db.from("lead_communications").insert({ lead_id, channel, direction: "outbound", provider, template_key: "daisy_journey_" + (channel === "sms" ? "text" : channel), subject: subject.slice(0, 200), summary: summary.slice(0, 1500), status, provider_message_id, metadata }).select("id"));

// The link for the spot they are at: their application, or their own booking page.
async function links(p: any, id: string) {
  if (id < "D4") return { text: SITE + "/application/", mail: await prephubEntry(db, p.id, "application") };
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env("SUPABASE_SERVICE_ROLE_KEY")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("book:" + p.id)));
  const t = p.id + "." + Array.from(mac.slice(0, 8)).map((b) => b.toString(16).padStart(2, "0")).join(""), page = `${SITE}/book/?t=${t}`;
  const { data: code } = await db.rpc("dpa_book_short_issue", { p_lead: p.id, p_token: t });
  return { text: /^[A-HJ-NP-Z2-9]{6}$/.test(String(code || "")) ? `${SITE}/${p.state === "FL" ? "35k" : "call"}?${code}` : page, mail: page };
}
async function sendText(p: any, id: string) {
  if (!p.can_text || !open("sms", p, Date.now())) return false;
  const w = words(id, await edits()), body = fill(w.txt, p, (await links(p, id)).text.replace("https://www.", "")) + "\n\nReply STOP to opt out.";
  const { data: cfg } = await db.rpc("prephub_sms_config"), c: any = cfg || {}, sid = c.account || env("TWILIO_ACCOUNT_SID"), tk = env("TWILIO_AUTH_TOKEN"), svc = env("TWILIO_MESSAGING_SERVICE_SID") || c.service;
  if (!sid || !tk || !svc) return false;
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(10000), headers: { Authorization: "Basic " + btoa(`${sid}:${tk}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: p.phone, From: "+16892681400", MessagingServiceSid: svc, Body: body }) }).catch(() => null);
  const j: any = await r?.json().catch(() => ({}));
  if (j?.code === 21610) await db.rpc("prephub_stop_phone", { p_phone: p.phone, p_source: "twilio_21610" });
  await record(p.id, "sms", w.stop, body, r?.ok ? "sent" : "failed", "twilio", j?.sid || null, { journey: id });
  return !!r?.ok;
}
async function sendEmail(p: any, id: string) {
  if (!p.can_email) return false;
  const w = words(id, await edits()), f = (t: string) => fill(t, p), [subject, body, button] = w.mail, href = (await links(p, id)).mail;
  const off = new URL(env("SUPABASE_URL") + "/functions/v1/webinar-public"), to = String(p.email).trim().toLowerCase();
  off.search = new URLSearchParams({ action: "unsubscribe", email: to, sig: await signedOptOut(to, env("SUPABASE_SERVICE_ROLE_KEY")) }).toString();
  const html = `<!doctype html><html><body style="margin:0"><div style="background:#F4F7FC;padding:28px 12px;font-family:Inter,Arial,sans-serif;color:#021124"><div style="max-width:560px;margin:0 auto;background:#fff;border-radius:22px;padding:32px 28px"><div style="font-weight:900;font-size:20px"><span style="color:#D22630">DPA</span> HELP CENTER</div>
<h1 style="margin:22px 0 0;font-size:28px;line-height:1.16;font-weight:900;letter-spacing:-.02em">${esc(f(subject))}</h1>${f(body).split(/\n\n+/).map((x) => `<p style="font-size:17px;line-height:1.55;margin:16px 0 0">${esc(x)}</p>`).join("")}
<a href="${esc(href)}" style="display:block;text-align:center;text-decoration:none;font-weight:800;font-size:17px;padding:17px 20px;border-radius:999px;margin-top:24px;background:#D22630;color:#fff">${esc(f(button))}</a><p style="margin:26px 0 0;font-size:16px;line-height:1.6">Let’s get you home,<br><b>The Down Payment Assistance Help Center LLC</b></p></div>
<p style="max-width:560px;margin:16px auto 0;text-align:center;font-size:12px;line-height:1.6;color:#52617C">The Down Payment Assistance Help Center LLC · Company NMLS #2927423 · Equal Housing Opportunity<br>30 N Gould St, Ste R, Sheridan, WY 82801<br><a href="${esc(off.href)}" style="color:#52617C">Unsubscribe</a></p></div></body></html>`;
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(10000), headers: { Authorization: "Bearer " + env("RESEND_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", reply_to: "info@dpahelpcenter.com", to: [to], subject: f(subject), html, headers: { "List-Unsubscribe": `<${off.href}>` } }) }).catch(() => null);
  const j: any = await r?.json().catch(() => ({}));
  await record(p.id, "email", f(subject), f(body), r?.ok ? "sent" : "failed", "resend", j?.id || null, { journey: id });
  return !!r?.ok;
}
async function dial(c: any) {
  const r = await fetch(VOICE + "/calls", { method: "POST", signal: AbortSignal.timeout(25000), headers: { "Content-Type": "application/json", "x-helux-key": env("HELUX_API_KEY") }, body: JSON.stringify({ call_id: c.id }) }).catch(() => null);
  const j: any = await r?.json().catch(() => ({}));
  await db.from("daisy_journey_calls").update(r?.ok ? { sid: j?.sid ?? null } : { status: "failed", result: { ...c.result, error: String(j?.error || "Phone server unavailable").slice(0, 200) }, ended_at: new Date().toISOString() }).eq("id", c.id).eq("status", "dialing");
  return !!r?.ok;
}

// Every five minutes: one step at most for each person, and only what the switches allow.
async function tick() {
  const s = await settings(); if (!s.calls_on && !s.texts_on && !s.emails_on) return { off: true };
  await db.from("daisy_journey_calls").update({ status: "lost", ended_at: new Date().toISOString() }).eq("status", "dialing").lt("created_at", new Date(Date.now() - 15 * 60000).toISOString());
  const done: any[] = []; let calls = 0;
  for (const p of await people()) {
    try {
      const n: any = next(p, Date.now(), s.started_at);
      if (n.ch === "call" && s.calls_on && calls < 2) {
        // One open call per person is enforced by the table itself, so two ticks can never dial the same person.
        const made = await db.from("daisy_journey_calls").insert({ lead_id: p.id, spot: n.id, mode: "phone", status: "dialing" }).select("*").single();
        if (made.error) continue;
        calls++; done.push([p.first_name, n.id, "call", await dial(made.data)]);
      } else if (n.ch === "sms" && s.texts_on) done.push([p.first_name, n.id, "text", await sendText(p, n.id)]);
      else if (n.ch === "email" && s.emails_on) done.push([p.first_name, n.id, "email", await sendEmail(p, n.id)]);
    } catch (e) { console.error("daisy-journey step", p.id, e instanceof Error ? e.message : e); }
  }
  return { done };
}

// What she can do during a call. Practice calls touch nothing outside their own row.
async function runTool(c: any, p: any, name: string, a: any, live: boolean, state: any) {
  const save = async (patch: any) => { c.result = { ...c.result, ...patch }; await db.from("daisy_journey_calls").update({ result: c.result }).eq("id", c.id); };
  if (name === "send_link") {
    if (c.result.link_sent) { if (c.result.emailed) return { sent: true, note: "Already texted and emailed on this call. Don't send again." }; const ok = live ? await sendEmail(p, c.spot) : true; await save({ emailed: ok }); return ok ? { sent: true, by: "email" } : { sent: false }; }
    let by = "text", ok = live ? await sendText(p, c.spot) : p.can_text !== false && !state?.fail_text;
    if (!ok) { by = "email"; ok = live ? await sendEmail(p, c.spot) : true; }
    await save({ link_sent: ok, link_by: by, link_at: new Date().toISOString(), ...(by === "email" ? { emailed: ok } : {}) });
    return ok ? { sent: true, by } : { sent: false };
  }
  if (name === "check_booking") {
    const at = live ? (await people(p.id))[0]?.next_call_at : state?.books && Date.now() - Date.parse(c.result.link_at || "") > (state.instant ? 0 : 10000) ? state.books : null;
    return at ? { booked: true, when: spoken(at) } : { booked: false };
  }
  if (name === "save_callback") {
    if (a.person_wanted) { await save({ person_wanted: new Date().toISOString(), callback: String(a.when || "").slice(0, 200) }); return { saved: true }; }
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(String(a.at || "")); let at: string | null = null;
    if (m) { const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]), seen = new Date(guess), off = guess - Date.parse(seen.toLocaleString("en-US", { timeZone: TZ }) + " UTC"); const t = guess + off, h = +m[4]; if (h >= 10 && h < 19 && t > Date.now() && t < Date.now() + 30 * 864e5) at = new Date(t).toISOString(); }
    if (!at) return { saved: false, note: "Ask for a time from 10 AM to 7 PM in the next few weeks, then save it again." };
    await save({ callback: String(a.when || "").slice(0, 200), callback_at: at }); return { saved: true, when: spoken(at) };
  }
  if (name === "save_note") { await save({ notes: [...(c.result.notes || []), String(a.note || "").slice(0, 400)] }); return { saved: true }; }
  if (name === "stop_contact") { if (live) take(await db.rpc("prephub_stop_phone", { p_phone: p.phone, p_source: "daisy_journey" })); await save({ stopped: true }); return { stopped: true }; }
  if (name === "end_call") { await save({ outcome: a.outcome }); return { ended: true }; }
  return { error: "Unknown tool" };
}
const OUTCOME: Record<string, string> = { link_sent: "Talked. Link sent.", booked: "Talked. Picked a time.", said_booked: "Talked. Said they picked a time.", callback: "Asked for a call back.", not_now: "Talked. Not right now.", stopped: "Asked us to stop.", wrong_person: "Not available or wrong number.", voicemail: "Left a voicemail.", spoke: "Talked." };
async function finished(c: any, b: any) {
  const none = !!b.no_answer, status = b.status === "failed" ? "failed" : "done", heard = (b.transcript || []).some((x: any) => x.role === "buyer");
  take(await db.from("daisy_journey_calls").update({ status, sid: b.sid || c.sid, transcript: b.transcript || [], result: { ...c.result, ...(none ? { outcome: "no_answer" } : {}) }, ended_at: new Date().toISOString() }).eq("id", c.id).select("id"));
  if (c.mode !== "phone" || !c.lead_id || status === "failed") return;
  const r = c.result || {}, talked = heard && !none && !["voicemail", "wrong_person"].includes(r.outcome), line = none ? "No answer." : OUTCOME[r.outcome] || (heard ? "Talked." : "No answer.");
  const more = [r.callback_at ? "Call back " + spoken(r.callback_at) + "." : "", r.person_wanted ? "Wants a person to call." : "", ...(r.notes || [])].filter(Boolean).join(" ");
  await record(c.lead_id, "call", "Daisy: " + words(c.spot).stop, (line + " " + more).trim(), talked ? "answered" : "completed", "twilio", b.sid || c.sid || null, { journey: c.spot, journey_call: c.id });
}

// Practice in text: an AI buyer talks to the same Daisy. Nobody is contacted.
async function ai(body: any) {
  const r = await fetch("https://api.openai.com/v1/responses", { method: "POST", signal: AbortSignal.timeout(40000), headers: { Authorization: "Bearer " + env("OPENAI_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ model: env("DAISY_AGENT_MODEL") || "gpt-6.1-sol", store: false, max_output_tokens: 1500, reasoning: { effort: "low" }, ...body }) });
  const j = await r.json(); if (!r.ok) throw Error(j.error?.message || "AI unavailable"); return j;
}
const said = (j: any) => (j.output || []).flatMap((x: any) => x.content || []).filter((x: any) => x.type === "output_text").map((x: any) => x.text).join(" ").trim();
async function practice(c: any, scene: any) {
  const p = c.result.person, lines: any[] = [{ role: "daisy", text: `Hi, is this ${p.first_name}?` }], input: any[] = [{ role: "assistant", content: lines[0].text }], state = { books: scene.books, instant: true, fail_text: scene.fail_text }; let over = false;
  try {
    const how = brief(c.spot, p, await edits());
    for (let turn = 0; turn < 14 && !over; turn++) {
      const heard = said(await ai({ instructions: `You are playing the person who answers a phone call. Speak only their words, naturally, one or two short sentences. Never act like an assistant. Who you are: ${scene.buyer}\nIf the caller has said goodbye, or you want to hang up, reply exactly [HANGS UP].`,
        input: lines.filter((l) => l.role !== "system").map((l) => ({ role: l.role === "daisy" ? "user" : "assistant", content: l.text })) }));
      if (heard.includes("[HANGS UP]")) { lines.push({ role: "system", text: "Buyer hangs up" }); break; }
      lines.push({ role: "buyer", text: heard }); input.push({ role: "user", content: heard });
      for (let k = 0; k < 5 && !over; k++) {
        const d = await ai({ instructions: how, tools, input }), text = said(d); input.push(...(d.output || [])); if (text) lines.push({ role: "daisy", text });
        const uses = (d.output || []).filter((x: any) => x.type === "function_call"); if (!uses.length) break;
        for (const u of uses) { const a = JSON.parse(u.arguments || "{}"), out = await runTool(c, p, u.name, a, false, state); lines.push({ role: "system", text: `${u.name} ${JSON.stringify(a)} → ${JSON.stringify(out)}` }); input.push({ type: "function_call_output", call_id: u.call_id, output: JSON.stringify(out) }); if (u.name === "end_call") over = true; }
      }
    }
    await db.from("daisy_journey_calls").update({ status: "done", transcript: lines, ended_at: new Date().toISOString() }).eq("id", c.id);
  } catch (e) { await db.from("daisy_journey_calls").update({ status: "error", transcript: [...lines, { role: "system", text: String(e).slice(0, 300) }], ended_at: new Date().toISOString() }).eq("id", c.id); }
}

Deno.serve(async (req) => {
  const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  try {
    const b = await req.json();
    if (String(b.action).startsWith("voice_")) { // the phone server
      if (!same(req.headers.get("x-helux-key") || "", env("HELUX_API_KEY"))) return reply({ error: "No." }, 401);
      const c = take(await db.from("daisy_journey_calls").select("*").eq("id", b.call_id).single()), live = c.mode === "phone";
      if (b.action === "voice_end") { await finished(c, b); return reply({ ok: true }); }
      const p = live ? (await people(c.lead_id))[0] : c.result.person;
      if (b.action === "voice_context") {
        // Everything is checked again right before the phone rings: switch, permission, hours, and that they are still at this spot.
        if (live) { const s = await settings(), n: any = p && next(p, Date.now(), s.started_at); if (!s.calls_on || c.status !== "dialing" || n?.ch !== "call" || n.id !== c.spot) return reply({ error: "locked" }, 403); }
        return reply({ phone: p.phone, name: p.first_name, kind: KIND[c.spot as keyof typeof KIND], instructions: brief(c.spot, p, await edits()), tools, closings: closings(p.first_name), mode: c.mode, buyer: c.result?.buyer || "" });
      }
      if (b.action === "voice_tool") return p ? reply(await runTool(c, p, b.name, b.args || {}, live, c.result)) : reply({ error: "Gone" }, 409);
      return reply({ error: "Unknown action" }, 400);
    }
    if (!same(req.headers.get("x-worker-secret") || "", (await db.rpc("prephub_autopilot_secret")).data || "")) return reply({ error: "No." }, 401);
    if (b.action === "tick") return reply(await tick());
    if (b.action === "plan") { const s = await settings(); return reply((await people()).map((p) => ({ name: p.first_name, can_call: p.can_call, can_text: p.can_text, can_email: p.can_email, ...next(p, b.at ? Date.parse(b.at) : Date.now(), b.on || s.started_at) }))); }
    if (b.action === "practice") {
      const ids = [];
      for (const s of (b.scenes || []).slice(0, 12)) {
        const c = take(await db.from("daisy_journey_calls").insert({ spot: s.spot, mode: s.loop ? "loop" : "practice", status: s.loop ? "dialing" : "running", result: { scene: s.name, person: { first_name: s.first_name || "Avery", state: s.state || "FL", can_text: s.can_text !== false }, ...(s.loop ? { buyer: s.buyer, books: s.books } : {}) } }).select("*").single());
        ids.push(c.id); EdgeRuntime.waitUntil(s.loop ? dial(c) : practice(c, s));
      }
      return reply({ ids });
    }
    return reply({ error: "Unknown action" }, 400);
  } catch (e) { console.error("daisy-journey", e instanceof Error ? e.message : e); return reply({ error: "Something went wrong." }, 500); }
});
