// deno-lint-ignore-file no-explicit-any
export function makeIg(d: any) {
  const { db, HttpError, sign, leadFromToken, book, etYmd, etToUtc, NOTICE_MIN, DAYS_AHEAD, OPEN_START, OPEN_END, SLOT, hideTaken } = d;
// Public Instagram booking page (/ig-call/): open times without a personal link, and booking right after the
// page creates the lead through prephub-intake. Only a lead created in the last hour, matched by lead ID + email, can book.
  async function pubSlots() {
  const earliest = Date.now() + NOTICE_MIN * 60000, list: string[] = [];
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const ymd = etYmd(new Date(Date.now() + i * 864e5));
    let t = etToUtc(ymd, OPEN_START).getTime(); const end = etToUtc(ymd, OPEN_END).getTime();
    for (; t + SLOT * 60000 <= end; t += SLOT * 60000) if (t >= earliest) list.push(new Date(t).toISOString());
  }
  return { slots: await hideTaken(list) };
}
  async function igBook(b: Record<string, any>) {
  const lid = String(b.lead_id || "").slice(0, 100), email = String(b.email || "").trim().toLowerCase();
  if (!/^DPA-[A-Za-z0-9-]+$/.test(lid) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Enter your name, phone and email.");
  const { data: l } = await db.from("prephub_leads").select("id,email,created_at,updated_at").eq("lead_id", lid).maybeSingle();
  // A returning lead is updated (not re-created) by prephub-intake, so the last hour counts from the latest update.
  const fresh = l ? Math.max(Date.parse(l.created_at) || 0, Date.parse(l.updated_at) || 0) : 0;
  if (!l || String(l.email || "").trim().toLowerCase() !== email || Date.now() - fresh > 3600000)
    throw new HttpError(403, "We couldn't find your details. Please try again.");
  const t = `${l.id}.${await sign(l.id)}`;
  const g = await leadFromToken(t);
  const r = await book({ t, industry: g.allowed[0], slot: b.slot, consent: true, sms: b.sms === true });
  const a = g.lead.assessment || {};
  // 100% ready: hand back their personal application link (same one the website gives 100% leads).
  let application: string | null = null;
  // Only for a lead created by this same visit. A returning lead gets it by email or text, never on an unsigned page.
  if ((Number(g.lead.current_readiness_score) || 0) >= 100 && Date.now() - Date.parse(l.created_at) < 3600000) {
    const { data: tok } = await db.rpc("prephub_issue_entry_link", { p_lead: l.id, p_destination: "application" });
    if (tok) application = "https://www.dpahelpcenter.com/application/#entry=" + encodeURIComponent(tok);
  }
  return { ...r, application, first_name: g.lead.first_name, score: Number(g.lead.current_readiness_score) || 0,
    areas: { credit: a.credit_640_plus === true || a.credit_640_plus === "Yes", income: a.income_70k_plus === true || a.income_70k_plus === "Yes",
      work: a.job_history_2yrs === true || a.job_history_2yrs === "Yes", taxes: a.tax_returns_2yrs === true || a.tax_returns_2yrs === "Yes" } };
}

  return { pubSlots, igBook };
}
