// What a realtor sees about a client who invited them: where they are, what's holding them back, and the answers behind the score.
// The client's own PREPHUB page writes the numbers it shows (credit_inputs.shown). Anything it hasn't written yet comes from their website answers, so both sides always match.
const num = (v) => { const n = Number(String(v ?? "").replace(/[^0-9.]/g, "")); return String(v ?? "").trim() === "" || !Number.isFinite(n) ? null : n; };
const yes = (v) => v === true || /^(yes|true)$/i.test(String(v ?? ""));
const usd = (n) => "$" + Math.round(n).toLocaleString("en-US");
export const STEPS = [["work", "Work history"], ["income", "Income & debt"], ["credit", "Credit"], ["taxes", "Taxes"], ["save", "Savings & fees"]];

// High: in PREPHUB on 3 or more of the last 14 days, and within the last 3. Medium: within the last 7. Low: longer than that.
export function activity(a, now = Date.now()) {
  const ago = a?.last ? (now - Date.parse(a.last)) / 864e5 : Infinity, days = a?.days || 0;
  return { last: a?.last || null, now: a?.now || "", days, level: days >= 3 && ago <= 3 ? 3 : ago <= 7 ? 2 : 1 };
}

export function clientRow(s, book, stage = {}, act) {
  const l = s.lead, a = l.assessment || {}, ci = book?.content?.credit_inputs || book?.ci || {}, q = ci.prepHubReadiness, x = ci.shown || {}, p2 = book?.p2 || {};
  const price = x.price ?? num(p2.price) ?? num(l.home_price), credit = x.credit ?? (num(p2.score) || num(l.credit_score)), income = x.income ?? num(l.household_income);
  const saved = x.saved ?? (ci.saved ?? (a.savings_range ? num(a.savings_amount) : null)), need = Math.round((price || 0) * .01 + 1000);
  const filed = (Array.isArray(a.tax_years_filed) ? a.tax_years_filed : []).map(Number), asked = (Array.isArray(a.tax_years_asked) ? a.tax_years_asked : []).map(Number).sort();
  const years = x.taxes || (asked.length ? Object.fromEntries(asked.map((y) => [y, filed.includes(y)])) : null), both = years ? Object.values(years).every(Boolean) : yes(a.tax_returns_2yrs) || /2.?_?years/i.test(l.tax_return_history || "");
  const sec = (k) => Number(q?.sections?.[k]) > 0, told = { work: yes(a.job_history_2yrs), income: (income || 0) >= 70000, credit: (credit || 0) >= 640, taxes: both, save: q ? q.savings === true : saved !== null && saved >= need };
  const ok = x.areas || { work: sec("employment") || !q?.assessed?.employment && told.work, income: sec("income") || !q?.assessed?.income && told.income, credit: sec("credit") || !q?.assessed?.credit && told.credit, taxes: sec("taxes") || !q?.assessed?.taxes && told.taxes, save: told.save };
  const missing = years ? Object.entries(years).filter(([, v]) => !v).map(([y]) => y) : [];
  const why = {
    work: "Needs to show 2 years of work.", income: income && income < 70000 ? `Household income is ${usd(income)}. The goal is $70,000 a year.` : "Needs to finish showing their income and debt.",
    credit: credit ? `Score is ${credit}. The goal is 640.` : "Needs to add their credit score.", taxes: missing.length ? `Still needs to file ${missing.join(" and ")}.` : "Needs 2 years of tax returns.",
    save: saved === null ? "Hasn’t told us what they have saved." : `Has ${usd(saved)} saved. The goal is ${usd(need)} for the escrow deposit and fees.`,
  };
  const steps = STEPS.map(([k, t]) => ({ k, t, ok: !!ok[k], ...(ok[k] ? {} : { why: why[k] }) })), p = steps.filter((i) => i.ok).length * 20;
  const docs = stage.docs || [], left = docs.filter((d) => !d.done).map((d) => d.label);
  const next = [{ k: "docs", t: "Documents", ok: docs.length > 0 && !left.length, n: docs.length ? `${docs.length - left.length} of ${docs.length}` : "" }, { k: "app", t: "Application", ok: !!stage.applied }, { k: "letter", t: "Pre-approved", ok: !!stage.letter }];
  const hold = steps.filter((i) => !i.ok).map(({ t, why }) => ({ t, why }));
  if (!hold.length && !stage.letter) { if (left.length) hold.push({ t: "Documents", why: `Still needs: ${left.join(", ")}.` }); hold.push(stage.applied ? { t: "Pre-approval", why: "With the lender for review." } : { t: "Application", why: "Ready to start their application." }); }
  const w = a.employment_history || l.employment_history || "";
  return { act: activity(act), id: s.id, n: [l.first_name, l.last_name].filter(Boolean).join(" ") || "A client", see: s.see, p, steps, next, hold, w: [book?.updated_at, l.updated_at, s.accepted_at].filter(Boolean).sort((m, n) => Date.parse(m) - Date.parse(n)).pop(),
    info: { phone: String(l.phone || "").replace(/\D/g, "").slice(-10), email: l.email || "", city: l.city || "", state: String(a.state || "").toUpperCase().slice(0, 2) || (/^3[01]|^39/.test(l.zip || "") ? "GA" : /^3[234]/.test(l.zip || "") ? "FL" : ""), zip: String(l.zip || "").slice(0, 5), price, dpa: num(l.estimated_dpa) || null, credit, income, people: num(a.household_size), saved, dti: x.dti ?? null,
      work: /switched/i.test(w) ? "2 years, switched jobs" : /college|graduat/i.test(w) ? "New graduate" : told.work ? "2 years, same job" : "In and out of work", pay: { w2: "W-2", "1099": "1099", both: "W-2 and 1099" }[String(a.pay_type || "").toLowerCase()] || "",
      taxes: years ? Object.entries(years).map(([y, v]) => `${y} ${v ? "✓" : "missing"}`).join(", ") : both ? "2 years filed" : "Missing a year", first: a.first_home === undefined ? "" : yes(a.first_home) ? "Yes" : "No", hero: a.hometown_job === undefined ? "" : yes(a.hometown_job) ? "Yes" : "No", since: l.created_at } };
}

export function realtorInvite({ first, from, name, esc }) {
  const own = /s$/i.test(first) ? first + "’" : first + "’s";
  const li = (b, s) => `<li style="margin-bottom:10px"><b>${b}:</b> ${s}</li>`;
  return { eyebrow: "YOU’RE INVITED", title: `Let’s guide ${own} home buying journey together.`, preheader: `${first} chose you as their realtor. See where they are and what’s next.`, subject: `You’re invited: let’s guide ${own} home buying journey together`, button: `Join ${own} journey`,
    bodyHtml: `<p>Hi ${esc(name.split(" ")[0])},</p><p>${esc(from)} is getting ready to buy a home with DPA Help Center and chose you as their realtor.</p><p>Here’s what you’ll have:</p><ul style="padding-left:20px;margin:0 0 20px">${li("Readiness", "how close they are to pre-approval")}${li("What’s left", "what they need to work on")}${li("Client info", "price, credit, income and savings")}${li("Live updates", "changes show up as they happen")}</ul><p>Tap the button and we’ll email you an 8-digit code to get in.</p>`,
    text: `Hi ${name.split(" ")[0]},\n\nLet’s guide ${own} home buying journey together. ${from} is getting ready to buy a home with DPA Help Center and chose you as their realtor.\n\nYou’ll see how close they are to pre-approval, what they need to work on, their information, and live updates.\n\nJoin ${own} journey: ` };
}
