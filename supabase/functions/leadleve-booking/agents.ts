// Agents + cards on file for LeadLeve (split from index.ts to keep each deploy file small).
// deno-lint-ignore-file no-explicit-any
export function makeAgents(d: any) {
  const { db, HttpError, sha, stripe, mail, SITE } = d;
async function who(token: string | null) { // who is signed in: the owner, or one of the workspace's agents
    if (!token) throw new HttpError(401, "Not logged in.");
    const { data: s } = await db.from("ws_sessions").select("workspace_id,email").eq("token_hash", await sha(token)).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (!s) throw new HttpError(401, "Not logged in.");
    const { data: ag } = await db.from("ws_agents").select("id,slot,name").eq("workspace_id", s.workspace_id).eq("active", true).ilike("email", s.email).maybeSingle();
    return { ws: s.workspace_id as string, email: s.email as string, agent: ag ?? null };
  }
  async function agentsList(ws: string) {
    const [{ data: ags }, { data: ls }] = await Promise.all([
      db.from("ws_agents").select("id,slot,name,email,phone,active,activated_at").eq("workspace_id", ws).order("slot"),
      db.from("ws_leads").select("agent_id,section").eq("workspace_id", ws).neq("section", "archived")]);
    const count = (id: string | null) => { const m: Record<string, number> = {}; (ls ?? []).filter((l) => (l.agent_id ?? null) === id).forEach((l) => { m[l.section] = (m[l.section] ?? 0) + 1; }); return m; };
    const { data: w } = await db.from("ws_workspaces").select("rr_cursor,owner_name,owner_in_rr").eq("id", ws).single();
    const agents = [1, 2, 3, 4, 5].map((slot) => { const a = (ags ?? []).find((x) => x.slot === slot); return a ? { ...a, counts: count(a.id) } : { slot, name: "", email: "", active: false, counts: {} }; });
    return { agents, owner: { name: w?.owner_name ?? "Owner", counts: count(null), in_rr: w?.owner_in_rr !== false }, rr_cursor: w?.rr_cursor ?? 0 };
  }
  async function agentInvite(ws: string, name: string, email: string) { // fresh sign-in: old sessions end, a new sign-in link goes out
    await db.from("ws_sessions").delete().eq("workspace_id", ws).ilike("email", email);
    const { data: w } = await db.from("ws_workspaces").select("owner_name,company,name").eq("id", ws).single();
    const who = String(w?.owner_name || "Your team lead").split(" ")[0];
    await mail([email], "Your LeadLeve sign-in", `<p>Hi ${String(name || "").split(" ")[0] || "there"},</p><p>${who} gave you access to the LeadLeve CRM. Tap below, enter this email (${email}), and type the 6-digit code we send you.</p>
      <p><a href="${SITE}/app/?login=1" style="display:inline-block;background:#021124;color:#fff;padding:12px 22px;border-radius:12px;text-decoration:none;font-weight:700">Sign in to LeadLeve</a></p>`);
  }
  const cardOut = (x: any, def: string | null) => { const c = x.card, now = new Date(); const expired = c.exp_year < now.getUTCFullYear() || (c.exp_year === now.getUTCFullYear() && c.exp_month < now.getUTCMonth() + 1);
    return { id: x.id, brand: c.brand, last4: c.last4, exp: `${c.exp_month}/${String(c.exp_year).slice(2)}`, primary: x.id === def, working: !expired, why: expired ? "Expired" : "" }; };
  async function cardsOf(cid: string | null) { // up to 3 cards, primary first
    if (!cid) return [];
    const [cu, l] = await Promise.all([stripe(`customers/${cid}`, undefined, "GET").catch(() => null), stripe(`customers/${cid}/payment_methods?type=card&limit=10`, undefined, "GET").catch(() => null)]);
    const def = cu?.invoice_settings?.default_payment_method ?? null; const list = (l?.data ?? []).map((x: any) => cardOut(x, def));
    if (list.length && !list.some((x: any) => x.primary)) list[0].primary = true;
    return list.sort((a: any, b: any) => Number(b.primary) - Number(a.primary));
  }
  async function payer(ws: string, slot: string, create: boolean) { // whose cards: the owner's (workspace) or an agent's
    if (slot === "owner") { const { data: w } = await db.from("ws_workspaces").select("stripe_customer_id").eq("id", ws).single();
      if (!w?.stripe_customer_id) throw new HttpError(400, "Start the membership first."); return w.stripe_customer_id as string; }
    return create ? await agentCustomer(ws, Math.floor(Number(slot))) : ((await agentCard(ws, Math.floor(Number(slot)))).a.stripe_customer_id ?? null);
  }
  async function ownsPm(cid: string, pm: string) { const x = await stripe(`payment_methods/${encodeURIComponent(pm)}`, undefined, "GET").catch(() => null); if (!x || x.customer !== cid) throw new HttpError(404, "Card not found."); }
  async function agentCard(ws: string, slot: number) { // card on file for an agent (kept by Stripe, never by us)
    const { data: a } = await db.from("ws_agents").select("id,name,email,phone,stripe_customer_id").eq("workspace_id", ws).eq("slot", slot).maybeSingle();
    if (!a) throw new HttpError(404, "Agent not found.");
    let card = null;
    if (a.stripe_customer_id) { const l = await stripe(`customers/${a.stripe_customer_id}/payment_methods?type=card&limit=1`, undefined, "GET").catch(() => null);
      const c = l?.data?.[0]?.card; if (c) { const now = new Date(); const expired = c.exp_year < now.getUTCFullYear() || (c.exp_year === now.getUTCFullYear() && c.exp_month < now.getUTCMonth() + 1);
        card = { brand: c.brand, last4: c.last4, exp: `${c.exp_month}/${String(c.exp_year).slice(2)}`, working: !expired && c.checks?.cvc_check !== "fail", why: expired ? "Expired" : "" }; } }
    return { a, card };
  }
  async function agentCustomer(ws: string, slot: number) {
    const { a } = await agentCard(ws, slot); if (!a.email) throw new HttpError(400, "Add the agent's email first.");
    if (a.stripe_customer_id) return a.stripe_customer_id as string;
    const c = await stripe("customers", { email: a.email, name: a.name || a.email, "metadata[workspace_id]": ws, "metadata[agent_id]": a.id });
    await db.from("ws_agents").update({ stripe_customer_id: c.id }).eq("id", a.id); return c.id as string;
  }
  async function agentCardLink(ws: string, slot: number, send: boolean) {
    const { a } = await agentCard(ws, slot); if (!a.email) throw new HttpError(400, "Add the agent's email first.");
    let cid = a.stripe_customer_id;
    if (!cid) { const c = await stripe("customers", { email: a.email, name: a.name || a.email, "metadata[workspace_id]": ws, "metadata[agent_id]": a.id }); cid = c.id;
      await db.from("ws_agents").update({ stripe_customer_id: cid }).eq("id", a.id); }
    const s = await stripe("checkout/sessions", { mode: "setup", customer: cid, "payment_method_types[0]": "card", success_url: `${SITE}/app/?card=saved`, cancel_url: `${SITE}/app/` });
    if (send) await mail([a.email], "Add your card to LeadLeve", `<p>Hi ${String(a.name || "").split(" ")[0] || "there"},</p><p>Tap below to add or update your card on file. It's a secure Stripe page.</p>
      <p><a href="${s.url}" style="display:inline-block;background:#021124;color:#fff;padding:12px 22px;border-radius:12px;text-decoration:none;font-weight:700">Add my card</a></p>`);
    return { url: s.url };
  }
  async function agentSave(ws: string, b: Record<string, any>) {
    const slot = Math.floor(Number(b.slot)); if (!(slot >= 1 && slot <= 5)) throw new HttpError(400, "Pick an agent slot.");
    const phone = String(b.phone ?? "").replace(/[^\d+]/g, "").slice(0, 16);
    const name = String(b.name || "").trim().slice(0, 80), email = String(b.email || "").trim().toLowerCase().slice(0, 160), active = b.active === true;
    if (active && (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) throw new HttpError(400, "Add the agent's name and email first.");
    const { data: prev } = await db.from("ws_agents").select("email").eq("workspace_id", ws).eq("slot", slot).maybeSingle();
    const { data: a } = await db.from("ws_agents").upsert({ workspace_id: ws, slot, name, email, active, ...(b.phone !== undefined ? { phone } : {}), ...(active ? { activated_at: new Date().toISOString() } : {}) }, { onConflict: "workspace_id,slot" }).select("id").single();
    // Sign-in: an active agent is a member of this workspace (email + 6-digit code). Deactivated = signed out and removed.
    for (const em of new Set([prev?.email, email].filter(Boolean) as string[])) {
      if (active && em === email) { const { data: m } = await db.from("ws_members").select("email").eq("workspace_id", ws).ilike("email", em).limit(1);
        if (!m?.length) await db.from("ws_members").insert({ workspace_id: ws, email: em, role: "agent" }); }
      else { await db.from("ws_members").delete().eq("workspace_id", ws).eq("role", "agent").ilike("email", em); await db.from("ws_sessions").delete().eq("workspace_id", ws).ilike("email", em); }
    }
    if (active && (!prev?.email || prev.email !== email || b.invite !== false)) await agentInvite(ws, name, email);
    return { ok: true, id: a?.id };
  }
  
  async function agentRoute(a: string, b: Record<string, any>, token: string | null): Promise<any> {
    const req = { headers: { get: (_: string) => token } };
  if (a === "whoami") { const w = await who(req.headers.get("x-ws-session")); return { email: w.email, role: w.agent ? "agent" : "owner", agent: w.agent }; }
    if (a === "agents_list") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only."); return await agentsList(w.ws); }
    if (a === "agent_save") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only."); return await agentSave(w.ws, b); }
    if (a === "agent_relogin") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        const { data: ag } = await db.from("ws_agents").select("name,email,active").eq("workspace_id", w.ws).eq("slot", Math.floor(Number(b.slot))).maybeSingle();
        if (!ag?.email || !ag.active) throw new HttpError(400, "Activate the agent first."); await agentInvite(w.ws, ag.name ?? "", ag.email); return { ok: true }; }
    if (a === "agent_contact") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        const r = await agentCard(w.ws, Math.floor(Number(b.slot))); const cards = await cardsOf(r.a.stripe_customer_id); return { name: r.a.name, email: r.a.email, phone: r.a.phone, card: cards[0] ?? null, cards }; }
    if (a === "cards_list") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        return { cards: await cardsOf(await payer(w.ws, String(b.slot), false)) }; }
    if (a === "card_setup") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        const cid = await payer(w.ws, String(b.slot), true); if ((await cardsOf(cid)).length >= 3) throw new HttpError(400, "Up to 3 cards. Delete one first.");
        const si = await stripe("setup_intents", { customer: cid, "payment_method_types[0]": "card", usage: "off_session", "metadata[workspace_id]": w.ws }); return { clientSecret: si.client_secret }; }
    if (a === "card_saved") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        const cid = await payer(w.ws, String(b.slot), true); const si = await stripe(`setup_intents/${encodeURIComponent(String(b.setupIntentId || ""))}`, undefined, "GET");
        if (si.customer !== cid || si.status !== "succeeded") throw new HttpError(400, "That card didn't go through. Try again.");
        const cu = await stripe(`customers/${cid}`, undefined, "GET"); if (!cu?.invoice_settings?.default_payment_method || b.primary === true) await stripe(`customers/${cid}`, { "invoice_settings[default_payment_method]": String(si.payment_method) });
        return { cards: await cardsOf(cid) }; }
    if (a === "card_primary") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        const cid = await payer(w.ws, String(b.slot), false); if (!cid) throw new HttpError(404, "Card not found."); await ownsPm(cid, String(b.pm || ""));
        await stripe(`customers/${cid}`, { "invoice_settings[default_payment_method]": String(b.pm) }); return { cards: await cardsOf(cid) }; }
    if (a === "card_delete") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        const cid = await payer(w.ws, String(b.slot), false); if (!cid) throw new HttpError(404, "Card not found."); await ownsPm(cid, String(b.pm || ""));
        await stripe(`payment_methods/${encodeURIComponent(String(b.pm))}/detach`, {});
        const left = await cardsOf(cid); if (left.length) await stripe(`customers/${cid}`, { "invoice_settings[default_payment_method]": left[0].id }); return { cards: await cardsOf(cid) }; }
    if (a === "agent_card_link") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        return await agentCardLink(w.ws, Math.floor(Number(b.slot)), b.send === true); }
    if (a === "owner_contact") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        if (b.save === true) { const em = String(b.email || "").trim().toLowerCase().slice(0, 160), ph = String(b.phone || "").replace(/[^\d+]/g, "").slice(0, 16);
          if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) throw new HttpError(400, "That email doesn't look right.");
          await db.from("ws_workspaces").update({ contact_email: em || null, contact_phone: ph || null }).eq("id", w.ws); }
        const { data: x } = await db.from("ws_workspaces").select("owner_name,contact_email,contact_phone,stripe_customer_id").eq("id", w.ws).single();
        return { name: x?.owner_name ?? "", email: x?.contact_email ?? "", phone: x?.contact_phone ?? "", cards: await cardsOf(x?.stripe_customer_id ?? null) }; }
    if (a === "card_next") { // lead purchase declined: move to the next working backup card (never one already tried)
        const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        const cid = await payer(w.ws, "owner", false); const tried = new Set((Array.isArray(b.tried) ? b.tried : []).map(String));
        const next = (await cardsOf(cid)).find((c: any) => !tried.has(c.id) && c.working);
        if (!next) return { none: true };
        await stripe(`customers/${cid}`, { "invoice_settings[default_payment_method]": next.id }); return { pm: next.id }; }
    if (a === "card_restore") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        const cid = await payer(w.ws, "owner", false); await ownsPm(cid, String(b.pm || "")); await stripe(`customers/${cid}`, { "invoice_settings[default_payment_method]": String(b.pm) });
        const { data: x } = await db.from("ws_workspaces").select("contact_email,owner_name").eq("id", w.ws).single();
        if (x?.contact_email) await mail([x.contact_email], "Your card on file didn't go through", `<p>Hi ${String(x.owner_name || "").split(" ")[0] || "there"},</p><p>We tried every card on file for your client purchase and none went through. Sign in to LeadLeve, open Agents, tap Contact on your card, and update your cards.</p><p><a href="${SITE}/app/">Open LeadLeve</a></p>`);
        return { ok: true }; }
    if (a === "owner_rr") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        await db.from("ws_workspaces").update({ owner_in_rr: b.on === true }).eq("id", w.ws); return { ok: true }; }
    if (a === "agent_assign") { const w = await who(req.headers.get("x-ws-session")); if (w.agent) throw new HttpError(403, "Owner only.");
        const to = b.agentId ? String(b.agentId) : null;
        if (to) { const { data: ag } = await db.from("ws_agents").select("id").eq("id", to).eq("workspace_id", w.ws).maybeSingle(); if (!ag) throw new HttpError(404, "Agent not found."); }
        const { error } = await db.from("ws_leads").update({ agent_id: to }).eq("id", String(b.leadId || "")).eq("workspace_id", w.ws); if (error) throw error; return { ok: true }; }
    return undefined;
  }
  return { who, agentRoute };
}
