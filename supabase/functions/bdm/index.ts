// Released Dec 23 2026 with migration 20261223100000.
// RealtorLeve BDM teams: the board, the agent spots, realtor steps, and the automatic updates to realtors.
// Signed in with the normal LeadLeve session, or with Doug's Manager session (he sees every team).
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { slugFor, updateText } from "./words.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const ORIGINS = ["https://leadleve.com", "https://www.leadleve.com", "https://www.dpahelpcenter.com", "https://dpahelpcenter.com", "https://dpahelpcenter.onrender.com"];
const SITE = "https://www.dpahelpcenter.com", LOGIN = "https://leadleve.com/app/?login=1";
class Problem extends Error { constructor(public status: number, message: string) { super(message); } }
const must = <T>(r: { data: T; error: any }) => { if (r.error) throw r.error; return r.data; };
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const ten = (s: unknown) => String(s ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const first = (s: unknown) => String(s ?? "").trim().split(/\s+/)[0] || "there";
const isId = (s: unknown) => /^[0-9a-f-]{36}$/i.test(String(s ?? ""));
const shell = (inner: string) => `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:28px;color:#021124;font-size:16px;line-height:1.5"><div style="font-weight:900;font-size:20px;letter-spacing:-.02em">REALTOR<span style="color:#D22630">LEVE</span></div>${inner}<p style="color:#5A6478;font-size:12px;margin-top:28px">RealtorLeve · DPA Help Center · info@dpahelpcenter.com</p></div>`;
const button = (href: string, label: string) => `<p style="margin:22px 0"><a href="${href}" style="display:inline-block;background:#021124;color:#fff;padding:13px 24px;border-radius:12px;text-decoration:none;font-weight:700">${label}</a></p>`;

async function mail(to: string, subject: string, html: string, text: string) {
  const key = Deno.env.get("RESEND_API_KEY"); if (!key || !to) return "skipped";
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(12000), headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "RealtorLeve <ready@mail.dpahelpcenter.com>", reply_to: "info@dpahelpcenter.com", to: [to], subject, html, text }) }).catch(() => null);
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
    body: new URLSearchParams({ To: "+1" + to, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: body }) }).catch(() => null);
  return r?.ok ? "sent" : "failed";
}

async function sendUpdates() {
  const list = must(await db.rpc("bdm_updates_claim")) as any[];
  for (const u of list) {
    const m = updateText(u);
    const [s, e] = await Promise.all([
      sms(u.to.phone, `DPA Help Center\n\n${m.text}\n\nReply STOP to end.`).catch(() => "failed"),
      mail(u.to.email, m.subject, shell(`<p style="margin-top:22px">${esc(m.text)}</p>${button(LOGIN, "Open RealtorLeve")}`), m.text + `\n\nOpen RealtorLeve: ${LOGIN}`).catch(() => "failed")]);
    await db.from("bdm_updates").update({ status: s === "sent" || e === "sent" ? "sent" : "failed", sms_status: s, email_status: e, sent_at: new Date().toISOString() }).eq("id", u.id);
  }
  return { sent: list.length };
}

type Who = { team: string; agent: string | null; doug: boolean };
async function who(req: Request, b: Record<string, any>): Promise<Who> {
  const token = req.headers.get("x-ws-session");
  if (token) {
    const s = must(await db.from("ws_sessions").select("workspace_id,email").eq("token_hash", await sha(token)).gt("expires_at", new Date().toISOString()).maybeSingle());
    if (!s) throw new Problem(401, "Not logged in.");
    const [w, m, a] = await Promise.all([db.from("ws_workspaces").select("id").eq("id", s.workspace_id).eq("industry", "bdm").eq("status", "active").maybeSingle(),
      db.from("ws_members").select("role").eq("workspace_id", s.workspace_id).eq("email", String(s.email).toLowerCase()).maybeSingle(),
      db.from("ws_agents").select("id").eq("workspace_id", s.workspace_id).eq("active", true).eq("email", String(s.email).toLowerCase()).maybeSingle()]);
    if (!must(w)) throw new Problem(403, "This login doesn't have a BDM team.");
    if (must(m)?.role === "owner") return { team: s.workspace_id, agent: null, doug: false };
    const agent = must(a); if (!must(m) || !agent) throw new Problem(401, "Your access was turned off.");
    return { team: s.workspace_id, agent: agent.id, doug: false };
  }
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const { data: u } = jwt ? await db.auth.getUser(jwt) : { data: null as any };
  const manager = u?.user ? must(await db.from("manager_members").select("user_id").eq("user_id", u.user.id).eq("active", true).maybeSingle()) : null;
  if (!manager) throw new Problem(401, "Not logged in.");
  return { team: isId(b.team) ? b.team : "", agent: null, doug: true };
}

async function saveAgent(team: string, b: Record<string, any>) {
  const slot = Math.floor(Number(b.slot)), name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80), email = String(b.email || "").trim().toLowerCase().slice(0, 160);
  const phone = ten(b.phone), city = String(b.city || "").trim().slice(0, 40), active = b.active === true;
  if (!(slot >= 1 && slot <= 5)) throw new Problem(400, "Pick one of the 5 spots.");
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !/^[2-9]\d{9}$/.test(phone)) throw new Problem(400, "Add their name, a 10-digit cell and an email.");
  const prev = must(await db.from("ws_agents").select("id,name,email,active").eq("workspace_id", team).eq("slot", slot).maybeSingle());
  if (prev && prev.email !== email && prev.name.toLowerCase() !== name.toLowerCase()) {
    const { count } = await db.from("bdm_clients").select("lead_id", { count: "exact", head: true }).or(`agent_id.eq.${prev.id},picked_id.eq.${prev.id}`);
    if (count) throw new Problem(409, `${prev.name} still has clients in this spot. Use an open spot for the new agent.`);
  }
  // One email opens one LeadLeve login, so an email already in use somewhere else can't be added here.
  const used = must(await db.from("ws_members").select("workspace_id,role").eq("email", email)) as any[];
  if (used.some((m) => m.workspace_id !== team || m.role === "owner")) throw new Problem(409, "That email already has a LeadLeve login. Use a different email.");
  const a = must(await db.from("ws_agents").upsert({ workspace_id: team, slot, name, email, phone, active, ...(active && !prev?.active ? { activated_at: new Date().toISOString() } : {}) }, { onConflict: "workspace_id,slot" }).select("id").single()) as any;
  for (const old of new Set([prev?.email, active ? null : email].filter((x) => x && (x !== email || !active)) as string[])) {
    must(await db.from("ws_members").delete().eq("workspace_id", team).eq("role", "member").eq("email", old));
    must(await db.from("ws_sessions").delete().eq("workspace_id", team).eq("email", old));
  }
  if (active) must(await db.from("ws_members").upsert({ workspace_id: team, email, role: "member" }, { onConflict: "workspace_id,email" }));
  // Their link never changes once made, so a link in a bio or on a card keeps working.
  let link = must(await db.from("bdm_links").select("slug").eq("agent_id", a.id).maybeSingle()) as any;
  if (link) must(await db.from("bdm_links").update({ first_name: first(name), city: city || null }).eq("agent_id", a.id));
  else {
    for (const slug of slugFor(name)) {
      const r = await db.from("bdm_links").insert({ slug, workspace_id: team, agent_id: a.id, first_name: first(name), city: city || null });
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
  if (b.action === "link") { // public: whose link is this, so the form can say who will be kept updated
    const k = must(await db.from("bdm_links").select("slug,first_name").eq("slug", String(b.slug || "").toLowerCase().slice(0, 30)).maybeSingle());
    return k ? { ok: true, slug: k.slug, first: k.first_name } : { ok: false };
  }
  const me = await who(req, b);
  let teams: any[] | undefined;
  if (me.doug) {
    teams = must(await db.from("ws_workspaces").select("id,name:owner_name").eq("industry", "bdm").eq("status", "active").order("created_at")) as any[];
    me.team = teams!.find((t) => t.id === me.team)?.id || teams![0]?.id || "";
    if (!me.team) return { role: "doug", teams, team: null, agents: [], clients: [] };
  }
  const board = async () => ({ role: me.doug ? "doug" : me.agent ? "agent" : "bdm", teams, ...(must(await db.rpc("bdm_board", { p_team: me.team, p_agent: me.agent })) as any) });
  if (b.action === "board") return await board();
  if (b.action === "agent_save") {
    if (me.agent) throw new Problem(403, "Only the BDM can change the team.");
    const r = await saveAgent(me.team, b); return { ...r, board: await board() };
  }
  if (!isId(b.lead)) throw new Problem(400, "Pick a client.");
  const c = must(await db.from("bdm_clients").select("*").eq("lead_id", b.lead).eq("workspace_id", me.team).maybeSingle()) as any;
  if (!c || (me.agent && c.agent_id !== me.agent && c.picked_id !== me.agent)) throw new Problem(404, "Client not found.");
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
    const raw = await req.text(); if (raw.length > 4000) throw new Problem(413, "Request is too large.");
    return reply(await route(req, JSON.parse(raw || "{}")));
  } catch (e) {
    if (e instanceof Problem) return reply({ error: e.message }, e.status);
    console.error("bdm", (e as any)?.message || e);
    return reply({ error: "Something went wrong. Please try again." }, 500);
  }
});
