// @ts-nocheck
// Lenders outside our system. Ours is already approved. Anyone else: the buyer asks, the office checks the public NMLS record and calls the company, then the lender accepts a privacy agreement.
// Only then can a paper be sent, and only to the email that was checked.
export const CHECKS = { person: "The name and NMLS number match the public record", active: "The license is active in Florida", company: "They work for this company on the record", email: "I called the company at the number on NMLS and they confirmed this email" };
export const CONSENT = "I want First-Time Homebuyers and DPA Help Center to share the papers I choose with this lender once they're verified.";
export const TERMS = `You're receiving private papers from a homebuyer who asked us to share them with you.

By accepting, you agree to:
1. Use these papers only for this buyer's home loan.
2. Keep them private and secure, and share them only with people working on this loan.
3. Follow the privacy and data security laws that apply to you.
4. Tell us right away at info@fthomebuyers.com if anyone sees them who shouldn't have.
5. Delete them when the buyer asks, unless the law says you have to keep them.

We can turn off your access at any time.`;
const clean = (x: unknown, n: number) => String(x || "").trim().replace(/\s+/g, " ").slice(0, n), digits = (x: unknown) => String(x || "").replace(/\D/g, ""), PERSONAL = /@(gmail|yahoo|hotmail|outlook|aol|icloud|live|msn|proton(mail)?|me)\./i;
export function lenders({ db, take, env, sha, same, hex, link, fmt }: any) {
  const now = () => new Date().toISOString();
  async function mail(to: string, subject: string, text: string) {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(10000), headers: { Authorization: "Bearer " + env("RESEND_API_KEY"), "Content-Type": "application/json" }, body: JSON.stringify({ from: "First-Time Homebuyers <ready@mail.dpahelpcenter.com>", reply_to: "info@fthomebuyers.com", to: [to], subject, text }) });
    if (!r.ok) throw Error("email " + r.status);
  }
  const of = async (c: any) => { const x = take(await db.from("ft_client_lender").select("ft_lenders(id,name,company,status,agreed_at)").eq("client_id", c.id).maybeSingle())?.ft_lenders; return x ? { id: x.id, name: x.name, company: x.company, state: x.status === "declined" ? "declined" : x.status === "checking" ? "checking" : x.agreed_at ? "verified" : "agreeing" } : null; };
  const sent = async (c: any, l: any, ids: string[]) => (l && ids.length ? take(await db.from("ft_lender_docs").select("document_id").eq("lender_id", l.id).in("document_id", ids)).map((x: any) => x.document_id) : []);
  async function drop(c: any) {
    const l = await of(c); if (!l) return; const ids = take(await db.from("ft_documents").select("id").eq("client_id", c.id)).map((x: any) => x.id);
    if (ids.length) take(await db.from("ft_lender_docs").delete().eq("lender_id", l.id).in("document_id", ids)); take(await db.from("ft_client_lender").delete().eq("client_id", c.id));
  }
  async function ask(c: any, b: any) {
    const name = clean(b.name, 80), company = clean(b.company, 100), nmls = digits(b.nmls), firm = digits(b.company_nmls), email = clean(b.email, 254).toLowerCase();
    if (!/\S+\s+\S+/.test(name)) return "Enter the loan officer's first and last name."; if (company.length < 2) return "Enter the company name."; if (!/^\d{3,10}$/.test(nmls)) return "Enter the loan officer's NMLS number."; if (!/^\d{3,10}$/.test(firm)) return "Enter the company's NMLS number.";
    if (nmls === firm) return "The loan officer and the company each have their own NMLS number."; if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return "Enter their work email."; if (b.ok !== true) return "Check the box so we can share your papers.";
    let l = take(await db.from("ft_lenders").select("*").eq("nmls", nmls).eq("email", email).eq("sample", c.sample).maybeSingle());
    if (l?.status === "declined") return "We couldn't verify this lender. Call us and we'll help.";
    if (!l) { if (take(await db.from("ft_lenders").select("id").eq("status", "checking").eq("sample", c.sample).gt("created_at", new Date(Date.now() - 864e5).toISOString())).length > 60) return "We're checking a lot of lenders right now. Try again tomorrow."; l = take(await db.from("ft_lenders").insert({ name, company, nmls, company_nmls: firm, email, sample: c.sample }).select("*").single()); }
    await drop(c); take(await db.from("ft_client_lender").insert({ client_id: c.id, lender_id: l.id, ok_text: CONSENT })); return "";
  }
  async function send(c: any, doc: string, on: boolean) {
    const l = await of(c); if (l?.state !== "verified") return "This lender isn't verified yet.";
    if (on) take(await db.from("ft_lender_docs").upsert({ document_id: doc, lender_id: l.id, sent_at: now() })); else take(await db.from("ft_lender_docs").delete().eq("document_id", doc).eq("lender_id", l.id)); return "";
  }
  // ---- Our side
  const list = async () => { const l = take(await db.from("ft_lenders").select("id,name,company,nmls,company_nmls,email,status,checks,decided_at,agreed_at,agreed_name,created_at,ft_client_lender(ft_clients(first_name))").eq("sample", false).order("created_at", { ascending: false }).limit(200)); return l.map((x: any) => ({ ...x, ft_client_lender: undefined, personal: PERSONAL.test(x.email), buyers: [x.ft_client_lender].flat().filter(Boolean).map((y: any) => y.ft_clients?.first_name).filter(Boolean) })); };
  async function decide(a: any, b: any) {
    const l = take(await db.from("ft_lenders").select("*").eq("id", String(b.id)).eq("sample", false).maybeSingle()); if (!l) return "That lender isn't on the list.";
    if (b.step === "approve") {
      if (!Object.keys(CHECKS).every((k) => b.checks?.[k] === true)) return "Check every box first.";
      if (l.status !== "approved") { await mail(l.email, "A homebuyer wants to share loan papers with you", `Hi ${l.name.split(" ")[0]},\n\nOne of our buyers asked us to share their loan papers with you. We checked your NMLS record and approved you.\n\nTo open them, go to:\n${link}\n\nSign in with this email address. You'll accept a short privacy agreement first.\n\nIf you weren't expecting this, call us at (833) 302-8953.\n\nFirst-Time Homebuyers`); }
      take(await db.from("ft_lenders").update({ status: "approved", checks: { ...CHECKS, by: `${a.first_name} ${a.last_name || ""}`.trim() }, decided_by: a.id, decided_at: now() }).eq("id", l.id));
    } else if (b.step === "decline") { take(await db.from("ft_lender_docs").delete().eq("lender_id", l.id)); take(await db.from("ft_lenders").update({ status: "declined", decided_by: a.id, decided_at: now(), token_hash: null, code_hash: null }).eq("id", l.id)); }
    else if (b.step === "again") take(await db.from("ft_lenders").update({ status: "checking", checks: null, agreed_at: null, agreed_name: null, agreed_text: null, token_hash: null }).eq("id", l.id));
    else return "Pick approve or decline."; return "";
  }
  // ---- The lender's own page
  async function door(b: any, reply: any) {
    const email = clean(b.email, 254).toLowerCase(), row = async () => take(await db.from("ft_lenders").select("*").eq("email", email).eq("sample", false).eq("status", "approved").order("decided_at", { ascending: false }).limit(1))[0];
    if (b.action === "lender_code") {
      const l = email && await row();
      if (l && (!l.code_sent || Date.now() - Date.parse(l.code_sent) > 6e4)) { const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1e6, code = String(n).padStart(6, "0"); take(await db.from("ft_lenders").update({ code_hash: await sha(l.id + code), code_expires: new Date(Date.now() + 6e5).toISOString(), code_sent: now(), code_tries: 0 }).eq("id", l.id)); await mail(l.email, `Your sign-in code is ${code}`, `Your sign-in code is ${code}. It works for 10 minutes. We'll never call and ask you for it.\n\nFirst-Time Homebuyers`); }
      return reply({ ok: true }); // the same answer for every email
    }
    if (b.action === "lender_in") {
      const l = email && await row(); if (!l || !take(await db.rpc("ft_lender_try", { p_id: l.id })) || !same(await sha(l.id + digits(b.code)), l.code_hash)) return reply({ error: "That code didn't work. Check it or ask for a new one." }, 401);
      const token = hex(24); take(await db.from("ft_lenders").update({ token_hash: await sha(token), token_expires: new Date(Date.now() + 8 * 36e5).toISOString(), code_hash: null }).eq("id", l.id)); return reply({ token });
    }
    const l = /^[a-f0-9]{48}$/.test(b.lender_token || "") ? take(await db.from("ft_lenders").select("*").eq("token_hash", await sha(b.lender_token)).eq("status", "approved").gt("token_expires", now()).maybeSingle()) : null; if (!l) return reply({ error: "Sign in again.", signin: true }, 401);
    if (b.action === "lender_agree") { const name = clean(b.name, 80); if (b.ok !== true || !/\S+\s+\S+/.test(name)) return reply({ error: "Type your full name and check the box." }, 400); l.agreed_at = now(); take(await db.from("ft_lenders").update({ agreed_at: l.agreed_at, agreed_name: name, agreed_text: TERMS }).eq("id", l.id)); }
    if (!l.agreed_at) return reply({ name: l.name, terms: TERMS });
    const docs = take(await db.from("ft_lender_docs").select("sent_at,ft_documents(id,kind,label,path,saved_at,ft_clients(first_name))").eq("lender_id", l.id).order("sent_at", { ascending: false })).map((x: any) => ({ ...x.ft_documents, sent: x.sent_at }));
    if (b.action === "lender_open") { const f = docs.find((x: any) => x.id === b.id); if (!f) return reply({ error: "The buyer took that one back." }, 404); take(await db.from("ft_lender_opens").insert({ lender_id: l.id, document_id: f.id, name: f.label || "Purchase contract" })); return reply({ url: take(await db.storage.from("ft-documents").createSignedUrl(f.path, 120)).signedUrl }); }
    return reply({ name: l.name, papers: docs.map((x: any) => ({ id: x.id, name: x.label || "Purchase contract", buyer: x.ft_clients?.first_name, on: fmt(x.sent, { month: "short", day: "numeric" }) })) });
  }
  return { of, sent, ask, drop, send, list, decide, door };
}
