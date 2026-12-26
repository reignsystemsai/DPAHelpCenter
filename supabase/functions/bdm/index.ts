// Released Dec 23 2026 with migration 20261223100000.
// RealtorLeve BDM teams: the board, the agent spots, realtor steps, and the automatic updates to realtors.
// Signed in with the normal LeadLeve session, or with Doug's Manager session (he sees every team).
import { spaceText } from "../../../manager/text-spacing.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { realtorBrief, realtorClosings, realtorTools } from "./daisy.mjs";
import { askFor, checkinBrief, checkinClosings, factSheet, sortVoice } from "./checkins.mjs";
import { welcomeEmail } from "./welcome.mjs";
import { CONSENT, slugFor, updateText } from "./words.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const ORIGINS = ["https://leadleve.com", "https://www.leadleve.com", "https://www.dpahelpcenter.com", "https://dpahelpcenter.com", "https://dpahelpcenter.onrender.com"];
const SITE = "https://www.dpahelpcenter.com", LOGIN = "https://leadleve.com/app/?login=1", VOICE = "https://helux-ai-workforce.onrender.com/api/v1/bdm-realtor";
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
class Problem extends Error { constructor(public status: number, message: string) { super(message); } }
const must = <T>(r: { data: T; error: any }) => { if (r.error) throw r.error; return r.data; };
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const ten = (s: unknown) => String(s ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const first = (s: unknown) => String(s ?? "").trim().split(/\s+/)[0] || "there";
const isId = (s: unknown) => /^[0-9a-f-]{36}$/i.test(String(s ?? ""));
const shell = (inner: string) => `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:28px;color:#021124;font-size:16px;line-height:1.5"><div style="font-weight:900;font-size:20px;letter-spacing:-.02em">REALTOR<span style="color:#D22630">LEVE</span></div>${inner}<p style="color:#5A6478;font-size:12px;margin-top:28px">RealtorLeve · DPA Help Center · info@dpahelpcenter.com</p></div>`;
const button = (href: string, label: string) => `<p style="margin:22px 0"><a href="${href}" style="display:inline-block;background:#021124;color:#fff;padding:13px 24px;border-radius:12px;text-decoration:none;font-weight:700">${label}</a></p>`;

async function mail(to: string, subject: string, html: string, text: string, from = "RealtorLeve <ready@mail.dpahelpcenter.com>") {
  const key = Deno.env.get("RESEND_API_KEY"); if (!key || !to) return "skipped";
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(12000), headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, reply_to: "info@dpahelpcenter.com", to: [to], subject, html, text }) }).catch(() => null);
  return r?.ok ? "sent" : "failed";
}
async function sms(phone: string, body: string) {
  const to = ten(phone); if (!/^[2-9]\d{9}$/.test(to)) return "no_number";
  if (must(await db.rpc("ws_sms_stopped", { p_phone: to }))) return "stopped";
  const { data: cfg } = await db.rpc("prephub_sms_config");
  const sid = String((cfg as any)?.account || Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim(), tk = (Deno.env.get("TWILIO_AUTH_TOKEN") || "").trim();
  const svc = String(Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || (cfg as any)?.service || "").trim();
  if (!sid || !tk) return "not_configured";
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(12000),
    headers: { Authorization: "Basic " + btoa(`${sid}:${tk}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: "+1" + to, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: spaceText(body) }) }).catch(() => null);
  return r?.ok ? "sent" : "failed";
}

async function sendUpdates() {
  const list = must(await db.rpc("bdm_updates_claim")) as any[];
  for (const u of list) {
    const m = updateText(u);
    const [s, e] = await Promise.all([
      !u.to.ok ? "no_permission" : sms(u.to.phone, `DPA Help Center\n\n${m.text}\n\nReply STOP to end.`).catch(() => "failed"),
      mail(u.to.email, m.subject, shell(`<p style="margin-top:22px">${esc(m.text)}</p>${button(LOGIN, "Open RealtorLeve")}`), m.text + `\n\nOpen RealtorLeve: ${LOGIN}`).catch(() => "failed")]);
    await db.from("bdm_updates").update({ status: s === "sent" || e === "sent" ? "sent" : "failed", sms_status: s, email_status: e, sent_at: new Date().toISOString() }).eq("id", u.id);
  }
  return { sent: list.length };
}

// Daisy's calls. The phone server asks for the words, runs her tools here, and hands back the transcript.
async function dial(id: string) {
  const r = await fetch(VOICE + "/calls", { method: "POST", signal: AbortSignal.timeout(25000), headers: { "Content-Type": "application/json", "x-helux-key": Deno.env.get("HELUX_API_KEY") || "" }, body: JSON.stringify({ call_id: id }) }).catch(() => null);
  const j = await r?.json().catch(() => ({})) as any;
  await db.from("bdm_calls").update(r?.ok ? { sid: j?.sid ?? null } : { status: "failed", result: { error: String(j?.error || "Phone server unavailable").slice(0, 200) }, ended_at: new Date().toISOString() }).eq("id", id).eq("status", "dialing");
  return !!r?.ok;
}
async function workCalls() {
  const ids = (must(await db.rpc("bdm_calls_claim")) as any[]).map((x) => typeof x === "string" ? x : Object.values(x)[0] as string);
  for (const id of ids) await dial(id);
  return { dialed: ids.length };
}
async function clientName(c: any) {
  if (c.client || !c.lead_id) return c.client || "your client";
  return must(await db.from("prephub_leads").select("first_name").eq("id", c.lead_id).single())?.first_name || "your client";
}
// Check-ins: Daisy reads the notes and where the leads are, then sums up or drafts. The BDM always sees it before anything goes out.
async function think(q: { system: string; user: string; format: unknown }) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY") || ""}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "gpt-4.1-mini", temperature: 0.3, messages: [{ role: "system", content: q.system }, { role: "user", content: q.user }], response_format: q.format }) }).catch(() => null);
  if (!r?.ok) { console.error("Daisy check-in", r?.status); throw new Problem(502, "Daisy couldn't do that just now. Try again."); }
  try { return JSON.parse((await r.json()).choices[0].message.content); } catch { throw new Problem(502, "Daisy couldn't do that just now. Try again."); }
}
async function hear(audio: string, mime: string) {
  if (!audio || audio.length > 8e6) throw new Problem(400, "That recording is too long. Keep it under 2 minutes.");
  let bytes; try { bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)); } catch { throw new Problem(400, "That recording didn't come through. Try again."); }
  if (bytes.length < 1500) throw new Problem(400, "I didn't catch that. Tap the mic and try again.");
  const type = String(mime || "").split(";")[0], ext = ({ "audio/mp4": "mp4", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav" } as Record<string, string>)[type] || "webm", form = new FormData();
  form.set("file", new Blob([bytes], { type: type || "audio/webm" }), `voice.${ext}`); form.set("model", "gpt-4o-mini-transcribe"); form.set("prompt", "Daisy, RealtorLeve, PrepHub, DPA ready, pre-approved, showings.");
  const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", signal: AbortSignal.timeout(45000), headers: { Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY") || ""}` }, body: form }).catch(() => null);
  const text = r?.ok ? String((await r.json()).text || "").trim().slice(0, 1500) : ""; if (!text) throw new Problem(502, "I didn't catch that. Tap the mic and try again."); return text;
}
async function factsFor(team: string, a: any, bdm: string) {
  const [leads, notes, calls] = await Promise.all([db.from("bdm_clients").select("*,prephub_leads(first_name)").eq("workspace_id", team).or(`agent_id.eq.${a.id},picked_id.eq.${a.id}`).order("came_at", { ascending: false }),
    db.from("bdm_notes").select("note,via,created_at").eq("agent_id", a.id).order("created_at", { ascending: false }).limit(15),
    db.from("bdm_calls").select("transcript,ended_at").eq("agent_id", a.id).eq("mode", "phone").eq("status", "done").order("created_at", { ascending: false }).limit(2)]);
  const board = must(await db.rpc("bdm_board", { p_team: team, p_agent: a.id })) as any, needs = new Map(board.clients.map((x: any) => [x.id, x.k]));
  return factSheet({ agent: a.name, bdm, notes: must(notes), leads: (must(leads) as any[]).filter((l) => needs.has(l.lead_id)).map((l) => ({ ...l, first: l.prephub_leads?.first_name, needs: needs.get(l.lead_id) })),
    calls: (must(calls) as any[]).filter((c) => c.ended_at).map((c) => ({ at: c.ended_at, lines: (c.transcript || []).filter((t: any) => t.role !== "system").map((t: any) => `${t.role === "daisy" ? "Daisy" : "Agent"}: ${t.text}`).join(" ").slice(0, 1500) })) });
}
async function voice(req: Request, b: Record<string, any>) {
  if (!same(req.headers.get("x-helux-key") || "", Deno.env.get("HELUX_API_KEY") || "")) throw new Problem(401, "No.");
  const c = must(await db.from("bdm_calls").select("*").eq("id", b.call_id).single()) as any;
  if (b.action === "voice_context") { // permission is checked again right before the phone rings; an owner test is marked by hand
    if (c.mode === "phone" && !c.result?.owner_test && !(must(await db.rpc("bdm_person_ok", { p_team: c.workspace_id, p_agent: c.agent_id, p_phone: c.phone })) as any).ok) throw new Problem(403, "locked");
    if (c.result?.purpose === "checkin") return { phone: "+1" + ten(c.phone), name: first(c.name), kind: "realtor", mode: c.mode, instructions: checkinBrief({ name: c.name, words: c.result.words, bdm: c.result.bdm }), tools: realtorTools, news: "checking in for", closings: checkinClosings({ name: c.name, bdm: c.result.bdm }), buyer: c.result?.scene || "" };
    return { phone: "+1" + ten(c.phone), name: first(c.name), kind: "realtor", mode: c.mode, instructions: realtorBrief({ name: c.name, client: await clientName(c) }), tools: realtorTools, news: "DPA ready", closings: realtorClosings({ name: c.name, client: await clientName(c) }), buyer: c.result?.scene || "" };
  }
  const save = (patch: Record<string, unknown>) => db.from("bdm_calls").update({ result: { ...c.result, ...patch } }).eq("id", c.id);
  if (b.action === "voice_tool") {
    if (b.name === "save_note") { await save({ notes: [...(c.result?.notes || []), String(b.args?.note || "").slice(0, 400)] }); return { saved: true }; }
    if (b.name === "stop_calls") {
      await save({ stopped: true });
      if (c.mode === "phone" && c.workspace_id && !c.result?.owner_test) {
        const q = db.from("bdm_consents").select("email").eq("workspace_id", c.workspace_id);
        const k = must(await (c.agent_id ? q.eq("agent_id", c.agent_id) : q.is("agent_id", null)).order("created_at", { ascending: false }).limit(1).maybeSingle()) as any;
        must(await db.from("bdm_consents").insert({ workspace_id: c.workspace_id, agent_id: c.agent_id, name: c.name, email: k?.email || "", phone: c.phone, agreed: false, wording: "Asked Daisy to stop calling", details: "Said on a call", source: "call " + c.id }));
      }
      return { stopped: true };
    }
    if (b.name === "end_call") { await save({ outcome: b.args?.outcome }); return { ended: true }; }
    return { error: "Unknown tool" };
  }
  if (b.action === "voice_end") { // nobody picked up: one more try two hours later, then we leave it to the text and email
    const again = b.no_answer && c.mode === "phone" && !c.manual && c.tries < 2;
    await db.from("bdm_calls").update({ status: again ? "queued" : b.status || "done", ...(again ? { due_at: new Date(Date.now() + 2 * 3600e3).toISOString() } : {}), transcript: b.transcript || [], sid: b.sid || c.sid, ended_at: new Date().toISOString() }).eq("id", c.id);
    if (c.result?.purpose === "checkin" && c.agent_id && c.mode === "phone" && !c.result.owner_test) { // what came of it goes in the past check-ins
      const o = c.result?.outcome, saved = (c.result?.notes || []).join(" ");
      const line = b.no_answer ? "Called. No answer." : o === "voicemail" ? "Called and left a voicemail." : o === "wrong_person" ? "Called. They weren't available." : o === "stopped" ? "Called. They asked not to get calls, so calls and texts are off." : `Talked to them about: ${c.result.words}${saved ? ` They said: ${saved}` : ""}`;
      await db.from("bdm_notes").insert({ workspace_id: c.workspace_id, agent_id: c.agent_id, agent_name: c.name, note: line.slice(0, 1500), via: "daisy_call", by_doug: c.result.doug === true });
    }
    return { ok: true };
  }
  throw new Problem(400, "Unknown action.");
}

type Who = { team: string; agent: string | null; doug: boolean; email?: string };
async function who(req: Request, b: Record<string, any>): Promise<Who> {
  const token = req.headers.get("x-ws-session");
  if (token) {
    const s = must(await db.from("ws_sessions").select("workspace_id,email").eq("token_hash", await sha(token)).gt("expires_at", new Date().toISOString()).maybeSingle());
    if (!s) throw new Problem(401, "Not logged in.");
    const [w, m, a] = await Promise.all([db.from("ws_workspaces").select("id").eq("id", s.workspace_id).eq("industry", "bdm").eq("status", "active").maybeSingle(),
      db.from("ws_members").select("role").eq("workspace_id", s.workspace_id).eq("email", String(s.email).toLowerCase()).maybeSingle(),
      db.from("ws_agents").select("id").eq("workspace_id", s.workspace_id).eq("active", true).eq("email", String(s.email).toLowerCase()).maybeSingle()]);
    if (!must(w)) throw new Problem(403, "This login doesn't have a BDM team.");
    if (must(m)?.role === "owner") return { team: s.workspace_id, agent: null, doug: false, email: s.email };
    const agent = must(a); if (!must(m) || !agent) throw new Problem(401, "Your access was turned off.");
    return { team: s.workspace_id, agent: agent.id, doug: false, email: s.email };
  }
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const { data: u } = jwt ? await db.auth.getUser(jwt) : { data: null as any };
  const manager = u?.user ? must(await db.from("manager_members").select("user_id").eq("user_id", u.user.id).eq("active", true).maybeSingle()) : null;
  if (!manager) throw new Problem(401, "Not logged in.");
  return { team: isId(b.team) ? b.team : "", agent: null, doug: true };
}

async function saveAgent(team: string, b: Record<string, any>) {
  const slot = Math.floor(Number(b.slot)), name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80), email = String(b.email || "").trim().toLowerCase().slice(0, 160);
  const phone = ten(b.phone), city = String(b.city || "").trim().slice(0, 40), license = String(b.license || "").trim().toUpperCase().slice(0, 20), brokerage = String(b.brokerage || "").trim().replace(/\s+/g, " ").slice(0, 80), active = b.active === true;
  if (!(slot >= 1 && slot <= 5)) throw new Problem(400, "Pick one of the 5 spots.");
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !/^[2-9]\d{9}$/.test(phone)) throw new Problem(400, "Add their name, a 10-digit cell and an email.");
  if (active && (!/^[A-Z0-9][A-Z0-9 .-]{3,}$/.test(license) || !/\d/.test(license) || brokerage.length < 2)) throw new Problem(400, "Add their real estate license number and the brokerage they work for.");
  const prev = must(await db.from("ws_agents").select("id,name,email,active").eq("workspace_id", team).eq("slot", slot).maybeSingle());
  if (prev && prev.email !== email && prev.name.toLowerCase() !== name.toLowerCase()) {
    const { count } = await db.from("bdm_clients").select("lead_id", { count: "exact", head: true }).or(`agent_id.eq.${prev.id},picked_id.eq.${prev.id}`);
    if (count) throw new Problem(409, `${prev.name} still has clients in this spot. Use an open spot for the new agent.`);
  }
  // One email opens one LeadLeve login, so an email already in use somewhere else can't be added here.
  const used = must(await db.from("ws_members").select("workspace_id,role").eq("email", email)) as any[];
  if (used.some((m) => m.workspace_id !== team || m.role === "owner")) throw new Problem(409, "That email already has a LeadLeve login. Use a different email.");
  const a = must(await db.from("ws_agents").upsert({ workspace_id: team, slot, name, email, phone, active, ...(active && !prev?.active ? { activated_at: new Date().toISOString() } : {}) }, { onConflict: "workspace_id,slot" }).select("id").single()) as any;
  if (prev && prev.email !== email && prev.name.toLowerCase() !== name.toLowerCase()) {
    must(await db.from("bdm_notes").update({ agent_id: null }).eq("agent_id", a.id)); must(await db.from("bdm_links").update({ seen_at: null }).eq("agent_id", a.id));
  }
  for (const old of new Set([prev?.email, active ? null : email].filter((x) => x && (x !== email || !active)) as string[])) {
    must(await db.from("ws_members").delete().eq("workspace_id", team).eq("role", "member").eq("email", old));
    must(await db.from("ws_sessions").delete().eq("workspace_id", team).eq("email", old));
  }
  if (active) must(await db.from("ws_members").upsert({ workspace_id: team, email, role: "member" }, { onConflict: "workspace_id,email" }));
  // Their link never changes once made, so a link in a bio or on a card keeps working.
  let link = must(await db.from("bdm_links").select("slug").eq("agent_id", a.id).maybeSingle()) as any;
  if (link) must(await db.from("bdm_links").update({ first_name: first(name), city: city || null, license: license || null, brokerage: brokerage || null }).eq("agent_id", a.id));
  else {
    for (const slug of slugFor(name)) {
      const r = await db.from("bdm_links").insert({ slug, workspace_id: team, agent_id: a.id, first_name: first(name), city: city || null, license: license || null, brokerage: brokerage || null });
      if (!r.error) { link = { slug }; break; }
      if (r.error.code !== "23505") throw r.error;
    }
    if (!link) throw new Problem(500, "Their link could not be made. Try again.");
  }
  const invite = active && (!prev?.active || prev.email !== email);
  if (invite) {
    const w = must(await db.from("ws_workspaces").select("owner_name").eq("id", team).single()) as any, url = `dpahelpcenter.com/${link.slug}`;
    await mail(email, `${first(w.owner_name)} added you to RealtorLeve`, shell(`<h2 style="margin:22px 0 8px">Hi ${esc(first(name))}, you're in.</h2>
      <p>${esc(first(w.owner_name))} added you to the team. Send your buyers to your own link, and we'll text and email you when they move: in PrepHub, DPA ready, and pre-approved.</p>
      <p style="font-size:14px;color:#5A6478;margin-bottom:2px">Your link</p><p style="font-size:20px;font-weight:800;margin:0"><a href="${SITE}/${link.slug}" style="color:#021124">${url}</a></p>
      ${button(LOGIN, "Log in to RealtorLeve")}<p style="font-size:14px;color:#5A6478">Log in with this email (${esc(email)}). We send you a 6-digit code each time.</p>`),
      `Hi ${first(name)}, ${first(w.owner_name)} added you to the team.\n\nYour link: ${url}\n\nLog in: ${LOGIN}\nUse this email. We send you a 6-digit code each time.`);
  }
  return { invited: invite };
}

const STEPS = ["showing_at", "contract_at", "closed_at"];
async function route(req: Request, b: Record<string, any>) {
  if (b.action === "send_updates") return await sendUpdates();
  if (b.action === "work_calls") return await workCalls();
  if (String(b.action).startsWith("voice_")) return await voice(req, b);
  if (b.action === "test_call") { // our own tests: a practice line, or a call to a number on the owner's test list. Never a realtor.
    if (!same(req.headers.get("x-worker-secret") || "", String((await db.rpc("prephub_autopilot_secret")).data || ""))) throw new Problem(401, "No.");
    const phone = "+1" + ten(b.phone);
    if (b.mode !== "loop" && !must(await db.from("dpa_ready_allow").select("value").eq("value", phone).maybeSingle())) throw new Problem(403, "locked");
    const d = must(await db.from("bdm_calls").insert({ name: String(b.name || "Doug"), phone, client: String(b.client || "Omar"), mode: b.mode === "loop" ? "loop" : "phone", manual: true, status: "dialing", tries: 1, started_at: new Date().toISOString(), result: { owner_test: true, scene: String(b.scene || "").slice(0, 600), ...(b.words ? { purpose: "checkin", words: String(b.words).slice(0, 600), bdm: String(b.bdm || "Lawrence") } : {}) } }).select("id").single()) as any;
    return { id: d.id, ok: await dial(d.id) };
  }
  if (b.action === "welcome") { // Doug's welcome to a new BDM. Only our own server can send it.
    if (!same(req.headers.get("x-worker-secret") || "", String((await db.rpc("prephub_autopilot_secret")).data || ""))) throw new Problem(401, "No.");
    if (!isId(b.team) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(b.to || ""))) throw new Problem(400, "Pick a team and an address.");
    const w = must(await db.from("ws_workspaces").select("owner_name").eq("id", b.team).eq("industry", "bdm").single()) as any, m = must(await db.from("ws_members").select("email").eq("workspace_id", b.team).eq("role", "owner").limit(1).single()) as any;
    const e = welcomeEmail({ name: w.owner_name, login: m.email, url: LOGIN, opener: String(b.opener || "I'm glad you're here. Your page is ready.").slice(0, 300) });
    for (const from of ['"Doug Thompson, DPA Help Center" <info@dpahelpcenter.com>', '"Doug Thompson, DPA Help Center" <ready@mail.dpahelpcenter.com>']) if (await mail(String(b.to), e.subject, e.html, e.text, from) === "sent") return { sent: true, from };
    throw new Problem(502, "The email didn't go through.");
  }
  if (b.action === "link") { // public: whose link is this, so the form can say who will be kept updated
    const k = must(await db.from("bdm_links").select("slug,first_name").eq("slug", String(b.slug || "").toLowerCase().slice(0, 30)).maybeSingle());
    return k ? { ok: true, slug: k.slug, first: k.first_name } : { ok: false };
  }
  if (b.action === "started") { // public: they gave their details on someone's link and moved on to the score questions. Shown, never messaged.
    const t = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
    must(await db.rpc("bdm_start", { p_slug: t(b.slug, 30), p_name: t(b.name, 120), p_email: t(b.email, 200), p_phone: t(b.phone, 30), p_may: b.may_contact === true }));
    return { ok: true };
  }
  const me = await who(req, b);
  let teams: any[] | undefined;
  if (me.doug) {
    teams = must(await db.from("ws_workspaces").select("id,name:owner_name").eq("industry", "bdm").eq("status", "active").order("created_at")) as any[];
    me.team = teams!.find((t) => t.id === me.team)?.id || teams![0]?.id || "";
    if (!me.team) return { role: "doug", teams, team: null, agents: [], clients: [] };
  }
  const self = async () => { // the signed-in person and their answer about calls and texts
    const p = must(me.agent ? await db.from("ws_agents").select("name,phone").eq("id", me.agent).single() : await db.from("ws_workspaces").select("name:owner_name,phone:contact_phone").eq("id", me.team).single()) as any;
    const k = must(await db.rpc("bdm_person_ok", { p_team: me.team, p_agent: me.agent, p_phone: p.phone || "" })) as any;
    return { name: p.name, phone: p.phone || "", ok: k.ok, ask: !k.answered };
  };
  const board = async () => ({ ...(me.doug ? {} : { me: await self(), consent: CONSENT }), role: me.doug ? "doug" : me.agent ? "agent" : "bdm", teams, ...(must(await db.rpc("bdm_board", { p_team: me.team, p_agent: me.agent })) as any), started: must(await db.rpc("bdm_started_list", { p_team: me.team, p_agent: me.agent })), story: must(await db.rpc("bdm_story", { p_team: me.team, p_agent: me.agent })) });
  if (b.action === "board") {
    if (me.agent) await db.from("bdm_links").update({ seen_at: new Date().toISOString() }).eq("agent_id", me.agent).or(`seen_at.is.null,seen_at.lt.${new Date(Date.now() - 6e5).toISOString()}`);
    return await board();
  }
  if (b.action === "consent") {
    if (me.doug) throw new Problem(403, "Each person gives their own permission.");
    const phone = ten(b.phone), p = await self();
    if (!/^[2-9]\d{9}$/.test(phone)) throw new Problem(400, "Check your cell number. It needs 10 digits.");
    if (phone !== ten(p.phone)) must(me.agent ? await db.from("ws_agents").update({ phone }).eq("id", me.agent) : await db.from("ws_workspaces").update({ contact_phone: phone }).eq("id", me.team));
    must(await db.from("bdm_consents").insert({ workspace_id: me.team, agent_id: me.agent, name: p.name, email: me.email, phone, agreed: b.agree === true, wording: CONSENT.wording, details: CONSENT.details,
      ip: (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null, user_agent: (req.headers.get("user-agent") || "").slice(0, 300) || null }));
    return await board();
  }
  if (b.action === "agent_save") {
    if (me.agent) throw new Problem(403, "Only the BDM can change the team.");
    const r = await saveAgent(me.team, b); return { ...r, board: await board() };
  }
  if (b.action === "team_name") {
    if (me.agent) throw new Problem(403, "Only the BDM can change the team name.");
    must(await db.from("bdm_links").update({ team_title: String(b.title || "").trim().replace(/\s+/g, " ").slice(0, 40) || null }).eq("workspace_id", me.team).is("agent_id", null));
    return { board: await board() };
  }
  if (["checkin", "voice", "daisy", "daisy_send"].includes(b.action)) {
    if (me.agent) throw new Problem(403, "Check-ins are for the BDM.");
    const agents = must(await db.from("ws_agents").select("id,name,phone,active").eq("workspace_id", me.team).eq("active", true).order("slot")) as any[], a = agents.find((x) => x.id === b.agent);
    if (b.action === "voice") {
      if (!agents.length) throw new Problem(409, "Add an agent first.");
      const text = String(b.text || "").trim().slice(0, 1500) || await hear(String(b.audio || ""), b.mime), k = await think(sortVoice(text, agents, a?.id)), who = a || agents[k.agent - 1];
      return { text, agent: who?.id || null, what: k.what, about: String(k.about || "").slice(0, 200) };
    }
    if (!a) throw new Problem(404, "Pick an active agent.");
    const log = async (note: string, via: string) => must(await db.from("bdm_notes").insert({ workspace_id: me.team, agent_id: a.id, agent_name: a.name, note, via, by_doug: me.doug }));
    if (b.action === "checkin") {
      if (b.remove) { if (!isId(b.remove)) throw new Problem(400, "Pick a check-in."); must(await db.from("bdm_notes").delete().eq("id", b.remove).eq("workspace_id", me.team).eq("agent_id", a.id)); return { board: await board() }; }
      const note = String(b.note || "").trim().slice(0, 1500); if (!note) throw new Problem(400, "Say or type what you talked about.");
      await log(note, b.via === "voice" ? "voice" : "typed"); return { board: await board() };
    }
    const bdm = (must(await db.from("ws_workspaces").select("owner_name").eq("id", me.team).single()) as any).owner_name;
    if (b.action === "daisy") {
      if (!["summary", "text", "call"].includes(b.what)) throw new Problem(400, "Pick what Daisy should do.");
      const out = await think(askFor(b.what, await factsFor(me.team, a, bdm), a.name, String(b.about || "").slice(0, 200)));
      return b.what === "summary" ? { summary: [["Where they are", out.where], ["What you've talked about", out.talked], ["What's next", out.next]] } : { words: String(out.words).slice(0, 600) };
    }
    // Send: only what the BDM approved on screen, only to an agent who said yes, only in calling hours.
    const words = String(b.words || "").trim().slice(0, 600), n = first(a.name); if (words.length < 5) throw new Problem(400, "Add what Daisy should say.");
    const k = must(await db.rpc("bdm_person_ok", { p_team: me.team, p_agent: a.id, p_phone: a.phone || "" })) as any;
    if (!k.ok) throw new Problem(409, `${n} hasn't said yes to calls and texts yet. They're asked at their next login.`);
    if (!k.hours) throw new Problem(409, "Daisy reaches out between 9 AM and 8 PM. Try again then.");
    if (b.what === "text") {
      const { count } = await db.from("bdm_notes").select("id", { count: "exact", head: true }).eq("agent_id", a.id).eq("via", "daisy_text").eq("note", words).gt("created_at", new Date(Date.now() - 6e5).toISOString());
      if (count) throw new Problem(409, "That text was just sent.");
      if (await sms(a.phone, `${words}\n\nReply STOP to end.`) !== "sent") throw new Problem(502, "The text didn't go through. Try again in a minute.");
      await log(words, "daisy_text"); return { board: await board() };
    }
    if (b.what !== "call") throw new Problem(400, "Pick what Daisy should do.");
    if (!k.calls_on) throw new Problem(409, "Daisy's calls aren't turned on yet. She can send a text.");
    const { count } = await db.from("bdm_calls").select("id", { count: "exact", head: true }).eq("agent_id", a.id).eq("status", "dialing").gt("started_at", new Date(Date.now() - 6e5).toISOString());
    if (count) throw new Problem(409, `Daisy is already on a call with ${n}.`);
    const d = must(await db.from("bdm_calls").insert({ workspace_id: me.team, agent_id: a.id, name: a.name, phone: a.phone, manual: true, status: "dialing", tries: 1, started_at: new Date().toISOString(), result: { purpose: "checkin", words, bdm, doug: me.doug } }).select("id").single()) as any;
    if (!await dial(d.id)) throw new Problem(502, "The call didn't go through. Try again in a minute.");
    return { board: await board() };
  }
  if (!isId(b.lead)) throw new Problem(400, "Pick a client.");
  const c = must(await db.from("bdm_clients").select("*").eq("lead_id", b.lead).eq("workspace_id", me.team).maybeSingle()) as any;
  if (!c || (me.agent && c.agent_id !== me.agent && c.picked_id !== me.agent)) throw new Problem(404, "Client not found.");
  if (b.action === "transcript") {
    if (!me.doug) throw new Problem(403, "Only Doug can read call transcripts.");
    const list = must(await db.from("bdm_calls").select("id,name,status,manual,result,transcript,started_at,ended_at").eq("lead_id", c.lead_id).order("created_at", { ascending: false }).limit(5));
    return { calls: list };
  }
  if (b.action === "call") { // the manual button: Daisy calls the realtor now
    if (me.agent) throw new Problem(403, "Only the BDM can start this call.");
    if (!c.ready_at) throw new Problem(409, "Daisy calls once the client is DPA ready.");
    const a = c.agent_id ? must(await db.from("ws_agents").select("id,name,phone,active").eq("id", c.agent_id).single()) as any : null, w = must(await db.from("ws_workspaces").select("owner_name,contact_phone").eq("id", me.team).single()) as any;
    const to = a || { id: null, name: w.owner_name, phone: w.contact_phone, active: true }, k = must(await db.rpc("bdm_person_ok", { p_team: me.team, p_agent: to.id, p_phone: to.phone || "" })) as any;
    if (!k.calls_on) throw new Problem(409, "Daisy's calls aren't turned on yet.");
    if (!to.active) throw new Problem(409, `${first(to.name)} is deactivated.`);
    if (!k.ok) throw new Problem(409, `${first(to.name)} hasn't said yes to calls yet. They're asked at their next login.`);
    if (!k.hours) throw new Problem(409, "Daisy calls between 9 AM and 8 PM. Try again then.");
    const { count } = await db.from("bdm_calls").select("id", { count: "exact", head: true }).eq("lead_id", c.lead_id).in("status", ["dialing"]);
    if (count) throw new Problem(409, "Daisy is already on this call.");
    const d = must(await db.from("bdm_calls").insert({ lead_id: c.lead_id, workspace_id: me.team, agent_id: to.id, name: to.name, phone: to.phone, manual: true, status: "dialing", tries: 1, started_at: new Date().toISOString() }).select("id").single()) as any;
    if (!await dial(d.id)) throw new Problem(502, "The call didn't go through. Try again in a minute.");
    return await board();
  }
  if (b.action === "pick") {
    if (me.agent) throw new Problem(403, "Only the BDM can pick the agent.");
    if (c.agent_id) throw new Problem(409, "This client already belongs to the agent who sent them.");
    if (!c.approved_at) throw new Problem(409, "Pick an agent once they're pre-approved.");
    if (c.showing_at) throw new Problem(409, "Showings already started with this agent.");
    const a = isId(b.agent) ? must(await db.from("ws_agents").select("id").eq("id", b.agent).eq("workspace_id", me.team).eq("active", true).maybeSingle()) : null;
    if (!a) throw new Problem(400, "Pick an active agent.");
    if (c.picked_id && c.picked_id !== a.id) must(await db.from("bdm_updates").delete().eq("lead_id", c.lead_id).eq("kind", "picked"));
    must(await db.from("bdm_clients").update({ picked_id: a.id }).eq("lead_id", c.lead_id));
    must(await db.rpc("bdm_refresh", { p_lead: c.lead_id }));
    return await board();
  }
  if (b.action === "approve") { // the same mark the Manager makes on a client's record; it starts the handoff to the realtor
    if (!me.doug) throw new Problem(403, "Only the loan officer can mark a pre-approval.");
    const key = `manager-agent-contact:${c.lead_id}:19`;
    if (b.undo) {
      if (c.showing_at) throw new Problem(409, "Showings already started.");
      must(await db.from("prephub_workflow_events").delete().eq("event_key", key));
      must(await db.from("bdm_updates").delete().eq("lead_id", c.lead_id).in("kind", ["approved", "picked"]));
      must(await db.from("bdm_clients").update({ picked_id: null }).eq("lead_id", c.lead_id));
    } else if (!c.approved_at) must(await db.from("prephub_workflow_events").upsert({ lead_id: c.lead_id, event_key: key, event_type: "manager_lender_preapproval", data: { source: "bdm_board" } }, { onConflict: "event_key", ignoreDuplicates: true }));
    must(await db.rpc("bdm_refresh", { p_lead: c.lead_id }));
    return await board();
  }
  if (b.action === "step") { // the realtor marks showings, contract and closing, in order; undo takes back the last one
    const done = STEPS.filter((k) => c[k]).length;
    if (!c.approved_at) throw new Problem(409, "They need a pre-approval first.");
    if (!c.agent_id && !c.picked_id) throw new Problem(409, "Pick an agent first.");
    if (b.undo ? !done : done === 3 || b.step !== STEPS[done]) throw new Problem(409, "That client just moved. Check the list again.");
    must(await db.from("bdm_clients").update(b.undo ? { [STEPS[done - 1]]: null } : { [STEPS[done]]: new Date().toISOString() }).eq("lead_id", c.lead_id));
    return await board();
  }
  throw new Problem(400, "Unknown action.");
}

Deno.serve(async (req) => {
  const o = req.headers.get("origin") || "";
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin", "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[2],
    "Access-Control-Allow-Headers": "content-type,x-ws-session,authorization,apikey", "Access-Control-Allow-Methods": "POST,OPTIONS" };
  const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  try {
    // Signed-in people can send a voice recording, the phone server sends transcripts, and everyone else gets a small limit.
    const most = req.headers.get("x-ws-session") || req.headers.get("authorization") ? 8.5e6 : req.headers.get("x-helux-key") ? 4e5 : 4000;
    if (Number(req.headers.get("content-length") || 0) > most) throw new Problem(413, "Request is too large.");
    const raw = await req.text(); if (raw.length > most) throw new Problem(413, "Request is too large.");
    return reply(await route(req, JSON.parse(raw || "{}")));
  } catch (e) {
    if (e instanceof Problem) return reply({ error: e.message }, e.status);
    console.error("bdm", (e as any)?.message || e);
    return reply({ error: "Something went wrong. Please try again." }, 500);
  }
});
