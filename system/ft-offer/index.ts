// @ts-nocheck
// Offers, start to finish: the realtor says the terms, the buyer signs, the seller signs, and the signed copy lands with the buyer's documents and their lender.
// Made-up people can only ever sign the sample page. Real people only ever sign a real contract the agent added.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { LOANS, MARK, missing, pages, rows, usd } from "./form.ts";
import { hear, type } from "./words.ts";
const env = (k: string) => (Deno.env.get(k) || "").trim(), db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } }), BUCKET = "ft-documents", LINK = "https://www.fthomebuyers.com/offer/?k=";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const take = (r: any) => { if (r.error) throw Error(r.error.message); return r.data; }, no = (error: string, status = 400) => ({ error, status });
const hexed = (b: any) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""), sha = async (t: any) => hexed(await crypto.subtle.digest("SHA-256", typeof t === "string" ? new TextEncoder().encode(t) : t)), hex = (n: number) => hexed(crypto.getRandomValues(new Uint8Array(n)));
const s = (x: any, n = 120) => String(x ?? "").trim().replace(/\s+/g, " ").slice(0, n), ten = (p: any) => String(p || "").replace(/\D/g, "").slice(-10), EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }), plus = (d: string, n: number) => new Date(Date.parse(d + "T16:00:00Z") + n * 864e5).toISOString().slice(0, 10), nice = (d: any) => new Date(String(d).length === 10 ? d + "T16:00:00Z" : d).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });

async function text(phone: string, body: string) { // never to anyone who replied STOP
  const to = ten(phone); if (!/^[2-9]\d{9}$/.test(to) || take(await db.rpc("ws_sms_stopped", { p_phone: "+1" + to }))) return;
  const c = (await db.rpc("prephub_sms_config") as any).data, sid = c?.account || env("TWILIO_ACCOUNT_SID"), svc = env("TWILIO_MESSAGING_SERVICE_SID") || c?.service || "";
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(10000), headers: { Authorization: "Basic " + btoa(`${sid}:${env("TWILIO_AUTH_TOKEN")}`), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ To: "+1" + to, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: `First-Time Homebuyers\n\n${body}` }) }).catch(() => null); if (!r?.ok) console.error("ft-offer text", r?.status || "unreachable");
}
const tell = async (c: any, body: string) => { if (c.sample) return; const l = c.lead_id ? take(await db.from("prephub_leads").select("assessment").eq("id", c.lead_id).maybeSingle()) : null; if (l?.assessment?.sms_consent?.opted_in === true) await text(c.phone, body + "\n\nReply STOP to opt out."); };
const tellPro = async (id: string, body: string) => { const a = take(await db.from("ft_agents").select("phone,sample").eq("id", id).maybeSingle()); if (a && !a.sample && a.phone) await text(a.phone, body); };
async function mail(to: string, subject: string, body: string) { const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(8000), headers: { Authorization: "Bearer " + env("RESEND_API_KEY"), "Content-Type": "application/json" }, body: JSON.stringify({ from: "First-Time Homebuyers <ready@mail.dpahelpcenter.com>", to: [to], subject, text: body }) }).catch(() => null); return !!r?.ok; }

// ---- The page itself. What a person signs is exactly what they were shown: the fingerprint is taken before they sign.
const file = async (path: string) => { const u = take(await db.storage.from(BUCKET).createSignedUrl(path, 60)).signedUrl, r = await fetch(u); if (!r.ok) throw Error("file " + r.status); return new Uint8Array(await r.arrayBuffer()); };
const signs = async (o: any) => take(await db.from("ft_offer_signs").select("*").eq("offer_id", o.id).eq("version", o.version).order("id"));
async function build(o: any) {
  const pdf = await pages(o, await signs(o), o.base_path ? await file(o.base_path) : null), path = `${o.client_id}/offer-${o.id}-${hex(4)}.pdf`, up = take(await db.storage.from(BUCKET).createSignedUploadUrl(path));
  const r = await fetch(up.signedUrl, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: pdf }); if (!r.ok) throw Error("save page " + r.status);
  const old = o.doc_path; o.doc_path = path; o.doc_sha = await sha(pdf); take(await db.from("ft_offers").update({ doc_path: path, doc_sha: o.doc_sha }).eq("id", o.id)); if (old) await db.storage.from(BUCKET).remove([old]); return pdf.length;
}
const link = async (o: any) => o.doc_path ? take(await db.storage.from(BUCKET).createSignedUrl(o.doc_path, 600)).signedUrl : null;
const mark = (m: any) => { const x = String(m || ""); return x.length > 6 && x.length <= 12000 && MARK.test(x) ? x : null; };
async function sign(o: any, who: string, b: any, req: Request) {
  const name = s(b.name); if (!/\S+\s+\S+/.test(name)) return "Type your first and last name."; if (b.mark && !mark(b.mark)) return "That signature didn't come through. Clear it and try again."; if (b.sha !== o.doc_sha) return "This offer was just updated. Read it again, then sign.";
  const r = await db.from("ft_offer_signs").insert({ offer_id: o.id, version: o.version, who, name, mark: mark(b.mark), ip: (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 60) || null, device: (req.headers.get("user-agent") || "").slice(0, 200), doc_sha: o.doc_sha }); if (r.error && r.error.code !== "23505") throw Error(r.error.message); return null;
}
const move = async (o: any, from: string[], x: any) => { const r = take(await db.from("ft_offers").update(x).eq("id", o.id).eq("version", o.version).in("status", from).select("id")); if (r.length) Object.assign(o, x); return r.length > 0; };

// ---- What each side sees
const STATE = { draft: "Not sent yet", buyer: "Waiting for your client to sign", seller: "With the seller", signed: "Signed by everyone", declined: "The seller said no", hold: "On hold" };
const seen = (o: any) => ({ id: o.id, home: o.home, buyer: o.buyer, terms: o.terms, rows: rows(o), status: o.status, sha: o.doc_sha, on: nice(o.signed_at || o.sent_at || o.created_at) });
const offersOf = async (c: any, a?: string) => { let q = db.from("ft_offers").select("*").eq("client_id", c.id); if (a) q = q.eq("agent_id", a); return take(await q.order("created_at")); };
const snap = (h: any) => ({ id: h.id, address: h.address, city: h.city, state: h.state, zip: h.zip, price: h.price, photo: h.photos?.[0] || null, agent: h.list_agent, office: h.brokerage, phone: h.list_phone });
const HOME = "id,address,city,state,zip,price,photos,brokerage,list_agent,list_phone,status";
// Homes they just saw come first, then favorites, then homes on the list they share.
async function picks(c: any) {
  const shown = take(await db.from("ft_showings").select("home_id,slot").eq("client_id", c.id).in("status", ["pending", "accepted", "confirmed"]).order("slot", { ascending: false }).limit(20)), g = take(await db.from("ft_groups").select("id").eq("agent_client", c.id).limit(1))[0], shared = g ? take(await db.from("ft_devices").select("saved").eq("group_id", g.id)).flatMap((x: any) => x.saved || []) : [], ids = [...new Set([...shown.map((x: any) => x.home_id), ...(c.saved || []), ...shared])].slice(0, 30);
  if (!ids.length) return []; const h = take(await db.from("ft_homes").select(HOME).in("id", ids).eq("status", "Active")); return ids.map((i) => h.find((x: any) => x.id === i)).filter(Boolean).map((x: any) => ({ ...snap(x), why: shown.some((y: any) => y.home_id === x.id) ? "Showing" : "Favorite" }));
}
const CALLS = { inspector: "Home inspector", insurance: "Home insurance", title: "Title company", lender: "Lender" };
async function desk(a: any, c: any) {
  const o = await offersOf(c, a.id), team = take(await db.from("ft_team").select("role,ft_agents(id,company,phone,listed)").eq("client_id", c.id).in("role", ["inspector", "insurance"])), calls = take(await db.from("ft_calls").select("id,kind,ask,status,result,created_at,ft_agents(company)").eq("client_id", c.id).order("created_at", { ascending: false }).limit(12)), d = c.deal || {};
  return { client: { id: c.id, first: c.first_name }, picks: await picks(c), loans: LOANS, signature: a.signature, deal: d, sample: !!c.sample, offers: o.map((x: any) => ({ ...seen(x), state: STATE[x.status], missing: missing(x), ask: x.ask, own: !!x.base_path, opened: !!x.seller_opened })),
    reach: { title: d.title?.phone ? d.title.company : null, lender: d.lender?.phone ? d.lender.company : null, ...Object.fromEntries(["inspector", "insurance"].map((k) => [k, team.find((x: any) => x.role === k)?.ft_agents?.company || null])) },
    calls: calls.map((x: any) => ({ id: x.id, who: x.ft_agents?.company || x.ask?.company || CALLS[x.kind], status: x.status, on: nice(x.created_at), said: [x.result?.answer, x.result?.when && `Booked for ${x.result.when}`, x.result?.price, x.result?.need, ...(x.result?.notes || [])].filter(Boolean) })) };
}
const whole = (x: any, top: number) => { const n = Math.round(Number(x)); return Number.isFinite(n) && n > 0 && n <= top ? n : null; }, date = (x: any) => (/^20\d\d-\d\d-\d\d$/.test(String(x || "")) && !isNaN(Date.parse(x)) && x >= today() ? x : null);
function terms(o: any, x: any) { // only what was said changes
  const t = { ...o.terms }, set = (k: string, v: any) => { if (v === null) delete t[k]; else t[k] = v; }, has = (k: string) => k in x && x[k] !== undefined;
  if (has("price")) set("price", whole(x.price, 1e8)); for (const [k, top] of [["deposit", 1e7], ["deposit_days", 60], ["credit", 1e7], ["inspection_days", 60]] as any) if (has(k)) set(k, whole(x[k], top));
  if (has("down")) set("down", Number(x.down) >= 0 && Number(x.down) <= 100 && x.down !== "" && x.down !== null ? Number(x.down) : null); if (has("loan")) set("loan", LOANS.includes(x.loan) ? x.loan : null);
  for (const k of ["closing", "expires"]) if (has(k)) set(k, date(x[k])); for (const [k, n] of [["title", 100], ["extras", 300], ["seller", 120], ["seller_agent", 100]] as any) if (has(k)) set(k, s(x[k], n) || null); if (has("seller_email")) set("seller_email", EMAIL.test(s(x.seller_email)) ? s(x.seller_email).toLowerCase() : null); return t;
}

// ---- The realtor
async function agent(b: any, req: Request) {
  const a = /^[a-f0-9]{48}$/.test(b.pro_token || "") ? take(await db.from("ft_agents").select("*").eq("token_hash", await sha(b.pro_token)).gt("token_expires", new Date().toISOString()).maybeSingle()) : null; if (!a || (!a.active && !a.sample) || !["agent", "owner"].includes(a.role)) return { ...no("Sign in again.", 401), signin: true };
  const c = take(await db.from("ft_clients").select("*").eq("id", String(b.client)).eq("agent_id", a.id).maybeSingle()); if (!c) return no("That client isn't with you anymore.", 404);
  const mine = async (id: any) => take(await db.from("ft_offers").select("*").eq("id", String(id)).eq("client_id", c.id).eq("agent_id", a.id).maybeSingle());
  const start = async (ids: string[]) => { // one offer per home; opening the same home twice brings back the one they started
    const list = (await picks(c)).filter((h: any) => ids.includes(h.id)), had = await offersOf(c, a.id), l = c.lead_id ? take(await db.from("prephub_leads").select("last_name").eq("id", c.lead_id).maybeSingle()) : null, out: any[] = [];
    for (const { why, ...h } of list) { const old = had.find((x: any) => x.home_id === h.id && x.status !== "declined"); if (old) { out.push(old); continue; } out.push(take(await db.from("ft_offers").insert({ client_id: c.id, agent_id: a.id, home_id: h.id, home: h, buyer: c.signed_name || [c.first_name, c.sample ? "Sample" : l?.last_name].filter(Boolean).join(" "), terms: { ...(c.deal?.title?.company ? { title: c.deal.title.company } : {}), ...(h.agent ? { seller_agent: h.agent } : {}) } }).select("*").single())); } return out; };
  const edit = async (o: any, t: any, more: any = {}) => { if (o.status === "signed") return false; const x: any = { terms: t, ask: null, ...more }; if (o.status !== "draft") Object.assign(x, { status: "draft", version: o.version + 1, seller_hash: null, seller_opened: null }); return await move(o, [o.status], x); }; // any change means everyone signs again
  if (b.action === "pro_offers") return await desk(a, c);
  if (b.action === "pro_start") { const l = await start((Array.isArray(b.homes) ? b.homes : []).map(String).slice(0, 6)); return l.length ? await desk(a, c) : no("Pick a home that's still for sale."); }
  if (b.action === "pro_say") {
    let words = s(b.text, 1500); if (b.audio) words = await type(env, b.audio, b.mime); if (!words) return no("I didn't catch that. Try once more.", 422);
    const h = await picks(c), live = (await offersOf(c, a.id)).filter((x: any) => !["signed", "declined"].includes(x.status)), list = live.length && !b.more ? live.map((x: any) => x.home) : h, x = await hear(env, words, list.length, live.map((y: any) => { const { seller, seller_agent, seller_email, title, ...z } = y.terms; return z; })); if (x.act === "off" || !x.items.length) return { heard: words, say: "Tell me the homes and the terms, like the price, the deposit and the closing date.", ...(await desk(a, c)) };
    const pool = [...new Map([...list, ...h].map((y: any) => [y.id, y])).values()], find = (w: any) => { if (w.which) return [[...pool].sort((p, q) => (w.which === "cheapest" ? p.price - q.price : q.price - p.price))[0]]; const k = String(w.words || "").toLowerCase().trim(); if (k) return pool.filter((y: any) => `${y.address} ${y.city}`.toLowerCase().includes(k)); return w.n > 0 && list[w.n - 1] ? [list[w.n - 1]] : []; };
    const named = x.items.filter((i: any) => !i.home.all), bad = named.find((i: any) => find(i.home).length !== 1); if (bad) return { heard: words, say: find(bad.home).length ? "There's more than one home like that. Tell me the street number." : "Which home do you mean? Say the street name or its number on the list.", ...(await desk(a, c)) };
    if (named.length) await start(named.map((i: any) => find(i.home)[0].id)); const now = (await offersOf(c, a.id)).filter((y: any) => !["signed", "declined"].includes(y.status)); if (!now.length) return { heard: words, say: "Which home is this offer for? Pick it on the list or say the street name.", ...(await desk(a, c)) };
    const did: any[] = []; for (const o of now) { let hit = false; const v: any = {}; for (const i of x.items) { if (!i.home.all && find(i.home)[0].id !== o.home_id) continue; const said = Object.entries(i.terms).filter(([, y]) => y !== null); if (said.length || !i.home.all) hit = true; Object.assign(v, Object.fromEntries(said)); }
      if (v.over !== undefined && !v.price) v.price = o.home.price + v.over; const p = v.price || o.terms.price; if (v.deposit_pct && p) v.deposit = Math.round(p * v.deposit_pct / 100); if (v.credit_pct && p) v.credit = Math.round(p * v.credit_pct / 100); if (v.closing_days) v.closing = plus(today(), v.closing_days); const t = terms(o, v); // the order they say it in never matters
      if (hit && (JSON.stringify(t) === JSON.stringify(o.terms) || await edit(o, t))) did.push({ ...o, terms: t }); }
    const gaps = [...new Set(did.flatMap(missing))], say = !did.length ? "I didn't change anything. Tell me what to update." : `${did.length === 1 ? `I filled in ${did[0].home.address}` : `I filled in ${did.length} offers`}${did.length === 1 && did[0].terms.price ? ` at ${usd(did[0].terms.price)}` : ""}. ${gaps.length ? `I still need the ${gaps.length > 1 ? gaps.slice(0, -1).join(", ") + " and " + gaps.at(-1) : gaps[0]}.` : `Look ${did.length === 1 ? "it" : "them"} over, then tap Send.`}`; return { heard: words, say, ...(await desk(a, c)) };
  }
  if (b.action === "pro_mark") { const name = s(b.name), m = mark(b.mark); if (!/\S+\s+\S+/.test(name)) return no("Type your first and last name."); if (b.mark && !m) return no("That signature didn't come through. Clear it and try again."); a.signature = { name, mark: m }; take(await db.from("ft_agents").update({ signature: a.signature }).eq("id", a.id)); return await desk(a, c); }
  if (b.action === "pro_deal") { // who they are and how to reach them. Wire details are never kept here.
    const one = (x: any) => { const r = { company: s(x?.company, 100), person: s(x?.person, 80), phone: ten(x?.phone).length === 10 ? ten(x.phone) : "", email: EMAIL.test(s(x?.email)) ? s(x.email).toLowerCase() : "" }; return r.company ? r : null; }, d: any = { ...c.deal }; for (const k of ["title", "lender"]) if (k in b) { const v = one(b[k]); if (!v && s(b[k]?.person || b[k]?.phone || b[k]?.email)) return no("Add the company name."); if (/\d{8,}/.test(s(b[k]?.company) + " " + s(b[k]?.person))) return no("Only add their name, phone and email here. Never bank details."); d[k] = v; }
    if ("appraisal" in b) d.appraisal = ["ordered", "scheduled", "done", "in"].includes(b.appraisal) ? b.appraisal : null; if ("needs" in b) d.needs = s(b.needs, 400) || null; c.deal = d; take(await db.from("ft_clients").update({ deal: d }).eq("id", c.id)); return await desk(a, c);
  }
  if (b.action === "pro_call") { // Daisy calls one of the four people working on this purchase
    const k = String(b.kind), ask = s(b.ask, 300), h = new Date().toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23" }), hour = Number(h.match(/\d+/)?.[0]); if (!(k in CALLS)) return no("Pick who Daisy should call."); if (b.ok !== true) return no("Your client has to say yes before Daisy shares their details.");
    const t = k === "title" || k === "lender" ? c.deal?.[k] : null, p = t ? null : take(await db.from("ft_team").select("ft_agents(id,company,phone,listed,active)").eq("client_id", c.id).eq("role", k).maybeSingle())?.ft_agents; if (!t?.phone && !p?.phone) return no(`Add the ${CALLS[k].toLowerCase()} first.`); const o = (await offersOf(c, a.id)).filter((x: any) => x.status === "signed").at(-1) || (await offersOf(c, a.id)).at(-1); if (!o) return no("Start with the home. Add an offer first."); if (t && !ask) return no("Tell Daisy what to ask."); if (k === "inspector" && !ask) return no("Add the days that work for your client.");
    const who = t?.company || p.company, row: any = { client_id: c.id, pro_id: p?.id || null, kind: k, buyer: o.buyer, ask: { address: `${o.home.address}, ${o.home.city}, ${o.home.state} ${o.home.zip || ""}`.trim(), ...(t ? { company: t.company, phone: t.phone, person: t.person, question: ask } : k === "inspector" ? { days: ask } : { facts: ask }) } };
    if (c.sample) { take(await db.from("ft_calls").insert({ ...row, pro_id: null, practice: "preview", status: "done", ended_at: new Date().toISOString(), ask: { ...row.ask, company: who }, result: { notes: ["This is a preview, so no call was made. Daisy's answer shows here."] } })); return await desk(a, c); }
    if (/Sun/.test(h) || hour < 9 || hour >= 18) return no("Daisy calls companies Monday to Saturday, 9 AM to 6 PM Eastern.", 409); if (p && !(p.listed && p.active)) return no("They're one of our own people. Message them in the app.");
    if (take(await db.from("ft_calls").select("id").eq("client_id", c.id).eq("status", "dialing").gt("created_at", new Date(Date.now() - 48e4).toISOString())).length) return no("Daisy is already on a call for this client.", 409);
    const n = take(await db.from("ft_calls").insert(row).select("id").single()), r = await fetch(env("SUPABASE_URL") + "/functions/v1/ft-call", { method: "POST", headers: { "Content-Type": "application/json", "x-worker-secret": String(take(await db.rpc("prephub_autopilot_secret")) || "") }, body: JSON.stringify({ action: "dial", id: n.id }), signal: AbortSignal.timeout(30000) }).then((x) => x.json()).catch(() => null); return r?.ok ? await desk(a, c) : no("The call didn't go out. Try again in a minute.", 502);
  }
  if (b.action === "pro_try") { if (!c.sample) return no("Unknown request"); const token = hex(24); take(await db.from("ft_clients").update({ token_hash: await sha(token) }).eq("id", c.id)); return { token }; } // preview only: play the client
  const o = await mine(b.id); if (!o) return no("That offer changed. Pull it up again.", 404);
  if (b.action === "pro_save") { if (o.status === "signed") return no("Everyone already signed this one.", 409); if (!(await edit(o, terms(o, b.terms || {}), s(b.buyer) ? { buyer: s(b.buyer) } : {}))) return no("That offer just changed. Try again.", 409); return await desk(a, c); }
  if (b.action === "pro_drop") { if (o.status === "signed") return no("Everyone already signed this one, so it can't be deleted.", 409); const r = take(await db.from("ft_offers").delete().eq("id", o.id).neq("status", "signed").select("doc_path,base_path")); if (r.length) await db.storage.from(BUCKET).remove([r[0].doc_path, r[0].base_path].filter(Boolean)); return await desk(a, c); }
  if (b.action === "pro_file") { // the contract they already filled in, until ours can be filled in here
    if (!b.done) { if (b.type !== "application/pdf" || !(Number(b.size) > 0 && Number(b.size) <= 2e7)) return no("Choose a PDF up to 20 MB."); const path = `${c.id}/contract-${crypto.randomUUID()}.pdf`; return { path, url: take(await db.storage.from(BUCKET).createSignedUploadUrl(path)).signedUrl }; }
    if (!new RegExp(`^${c.id}/contract-[0-9a-f-]{36}\\.pdf$`).test(String(b.done))) return no("Choose the file again."); try { const f = await file(b.done); if (new TextDecoder().decode(f.slice(0, 4)) !== "%PDF") throw 0; await pages({ ...o, terms: o.terms }, [], f); } catch { return no("We couldn't open that PDF. Save it again without a password, then add it."); }
    const old = o.base_path; if (!(await edit(o, o.terms, { base_path: b.done }))) return no("Everyone already signed this one.", 409); if (old) await db.storage.from(BUCKET).remove([old]); return await desk(a, c);
  }
  if (b.action === "pro_view") { if (o.status === "draft" || !o.doc_path) await build(o); return { url: await link(o) }; }
  if (b.action === "pro_send") {
    if (!["draft", "hold"].includes(o.status)) return no("This one was already sent.", 409); if (!a.signature) return { ...no("Save your signature first."), signature: true }; const m = missing(o); if (m.length) return no(`Add the ${m.join(", ")}.`); if (!o.base_path && !c.sample) return no("Add the filled-in contract first. The Florida contract isn't licensed for our system yet.");
    if (o.status === "hold") { if (!(await move(o, ["hold"], { status: o.seller_hash ? "seller" : "buyer" }))) return no("That offer just changed.", 409); return await desk(a, c); }
    await build(o); const e = await sign(o, "agent", { ...a.signature, sha: o.doc_sha }, req); if (e) return no(e); await build(o); if (!(await move(o, ["draft"], { status: "buyer", sent_at: new Date().toISOString() }))) return no("That offer just changed. Try again.", 409);
    await tell(c, `${c.first_name}, your offer on ${o.home.address} is ready to sign.\n\nPrice: ${usd(o.terms.price)}\n\nOpen the app or fthomebuyers.com and tap Docs.`); return await desk(a, c);
  }
  if (b.action === "pro_link") { if (o.status !== "seller") return no("Your client signs first.", 409); const k = hex(24); if (!(await move(o, ["seller"], { seller_hash: await sha(k) }))) return no("That offer just changed.", 409); if (b.email) { const to = s(b.email).toLowerCase(); if (!EMAIL.test(to)) return no("Enter the listing agent's email."); take(await db.from("ft_offers").update({ terms: { ...o.terms, seller_email: to } }).eq("id", o.id)); if (!c.sample && !(await toSeller({ ...o, terms: { ...o.terms, seller_email: to } }, k, a))) return no("That email didn't go out. Try again.", 502); } return { link: LINK + k, sent: !!b.email && !c.sample, ...(await desk(a, c)) }; }
  return no("Unknown request");
}
const toSeller = (o: any, k: string, a: any) => mail(o.terms.seller_email, `Offer on ${o.home.address}`, `Hi${o.terms.seller_agent ? " " + o.terms.seller_agent.split(" ")[0] : ""},\n\n${a.first_name} ${a.last_name} at First-Time Homebuyers has a buyer who would love your seller's home at ${o.home.address}. The offer is ready, and the buyer has already signed.\n\nPrice: ${usd(o.terms.price)}\nClosing: ${nice(o.terms.closing)}${o.terms.expires ? `\nGood until: ${nice(o.terms.expires)}` : ""}\n\nYour seller can read it, sign it, or ask for a change here:\n${LINK}${k}\n\nPlease only share this link with your seller. Anyone who has it can sign.\n\nYou can reach ${a.first_name} at ${a.phone}.\n\nThank you,\nFirst-Time Homebuyers`);

// ---- The buyer
async function buyer(b: any, req: Request) {
  const c = /^[a-f0-9]{48}$/.test(b.token || "") ? take(await db.from("ft_clients").select("*").eq("token_hash", await sha(b.token)).gt("code_expires_at", new Date().toISOString()).maybeSingle()) : null; if (!c) return { ...no("Enter your pre-approval code again.", 401), locked: true };
  const list = async () => { const d = c.deal || {}; return { offers: (await offersOf(c)).filter((x: any) => x.status !== "draft").map(seen), deal: { title: d.title || null, lender: d.lender || null, appraisal: d.appraisal || null, needs: d.needs || null } }; };
  if (b.action === "offers") return await list(); const o = take(await db.from("ft_offers").select("*").eq("id", String(b.id)).eq("client_id", c.id).neq("status", "draft").maybeSingle()); if (!o) return no("That offer changed. Pull it up again.", 404);
  if (b.action === "offer_view") return { url: await link(o) };
  if (b.action === "offer_sign") {
    if (o.status !== "buyer") return no("This one isn't waiting for you.", 409); const e = await sign(o, "buyer", b, req); if (e) return no(e); const k = hex(24), a = take(await db.from("ft_agents").select("*").eq("id", o.agent_id).single()); await build(o); if (!(await move(o, ["buyer"], { status: "seller", seller_hash: await sha(k) }))) return no("This offer just changed. Pull it up again.", 409);
    const sent = !c.sample && o.terms.seller_email ? await toSeller(o, k, a) : false; await tellPro(o.agent_id, `${c.first_name} signed the offer on ${o.home.address}.\n\n${sent ? "It's on its way to the listing agent now." : "Open the app to send it to the listing agent."}`); return { ...(await list()), ...(c.sample ? { seller: "/offer/?k=" + k } : {}) };
  }
  return no("Unknown request");
}

// ---- The seller, from their private link
async function seller(b: any, req: Request) {
  const o = /^[a-f0-9]{48}$/.test(b.k || "") ? take(await db.from("ft_offers").select("*").eq("seller_hash", await sha(b.k)).maybeSingle()) : null; if (!o) return no("This link isn't open anymore. Ask the buyer's agent for a new one.", 404);
  const a = take(await db.from("ft_agents").select("first_name,last_name,phone").eq("id", o.agent_id).single()), view = async () => ({ home: o.home, buyer: o.buyer, rows: rows(o), status: o.status, sha: o.doc_sha, late: !!o.terms.expires && o.terms.expires < today(), agent: { name: `${a.first_name} ${a.last_name}`, phone: a.phone }, seller: o.terms.seller || "", asked: !!o.ask, url: await link(o) });
  if (b.action === "seller") { if (!o.seller_opened) take(await db.from("ft_offers").update({ seller_opened: new Date().toISOString() }).eq("id", o.id)); return await view(); }
  if (o.status !== "seller") return no(o.status === "hold" ? "This offer is on hold. Call the buyer's agent." : "This offer was already answered.", 409); if (o.terms.expires && o.terms.expires < today()) return no("This offer has ended. Call the buyer's agent.", 410);
  if (b.action === "seller_ask") { const t = s(b.text, 600); if (t.length < 3) return no("Tell the buyer what you'd like to change."); if (!(await move(o, ["seller"], { ask: t }))) return no("This offer just changed.", 409); await tellPro(o.agent_id, `The seller asked for a change on ${o.home.address}.\n\n"${t.slice(0, 200)}"\n\nOpen the app to answer.`); return await view(); }
  if (b.action === "seller_no") { if (!(await move(o, ["seller"], { status: "declined" }))) return no("This offer just changed.", 409); await tellPro(o.agent_id, `The seller said no to the offer on ${o.home.address}. Open the app to see it.`); return await view(); }
  if (b.action !== "seller_sign") return no("Unknown request");
  const c = take(await db.from("ft_clients").select("*").eq("id", o.client_id).single()), e = await sign(o, "seller", b, req); if (e) return no(e); const now = new Date().toISOString(); if (!(await move(o, ["seller"], { status: "signed", signed_at: now }))) return no("This offer just changed.", 409);
  const size = await build(o), was = take(await db.from("ft_documents").select("id").eq("client_id", c.id).eq("kind", "purchase_contract")); take(await db.from("ft_documents").insert({ client_id: c.id, kind: "purchase_contract", filename: `Signed contract, ${o.home.address}.pdf`.slice(0, 120), path: o.doc_path, mime: "application/pdf", size, added_by: "signing", saved_at: now, lender_at: now })); if (was.length) take(await db.from("ft_documents").update({ lender_at: null }).in("id", was.map((x: any) => x.id)));
  // Their steps fill in: under contract is done, and each due date is set from the terms.
  const d = today(), st = c.steps || {}; take(await db.from("ft_clients").update({ shared: [...new Set([...c.shared, "purchase_contract"])], steps: { ...st, contract: { ...st.contract, done: now }, deposit: { ...st.deposit, due: plus(d, o.terms.deposit_days) }, inspection: { ...st.inspection, due: plus(d, o.terms.inspection_days) }, keys: { ...st.keys, due: o.terms.closing } } }).eq("id", c.id));
  const rest = take(await db.from("ft_offers").update({ status: "hold" }).eq("client_id", c.id).neq("id", o.id).in("status", ["buyer", "seller"]).select("home")); // nobody buys two homes by accident
  await tell(c, `Congratulations, ${c.first_name}! The seller signed.\n\nYou're under contract on ${o.home.address}.\n\nOpen the app and tap Steps to see what's next.`); await tellPro(o.agent_id, `Signed by everyone: ${o.home.address}.\n\nIt's in ${c.first_name}'s documents and with the lender.${rest.length ? `\n\n${rest.length === 1 ? `The other offer, ${rest[0].home.address}, is` : `${rest.length} other offers are`} on hold. Open the app to finish or cancel.` : ""}`); return await view();
}

Deno.serve(async (req: Request) => {
  const reply = (x: any, status = 200) => Response.json(x, { status, headers: { ...CORS, "Cache-Control": "no-store" } }); if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS }); if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  try {
    const raw = await req.text(); if (raw.length > 4_000_000) return reply({ error: "That was a little long. Try a shorter one." }, 413); const b = JSON.parse(raw), act = String(b.action);
    if (act === "pro_say") { const ok = await db.rpc("ft_daisy_ok", { p_who: (await sha("offer:" + b.pro_token)).slice(0, 24) }); if (ok.error) throw Error(ok.error.message); if (!ok.data) return reply({ error: "Daisy needs a short break. You can type the terms." }, 429); }
    const { status, ...r }: any = await (act.startsWith("pro_") ? agent : act.startsWith("seller") ? seller : buyer)(b, req).then((x: any) => (x.error ? x : { data: x })); return r.error ? reply(r, status) : reply(r.data);
  } catch (e) { console.error("ft-offer", e instanceof Error ? e.message : e); return reply({ error: "Something went wrong. Please try again." }, 500); }
});
