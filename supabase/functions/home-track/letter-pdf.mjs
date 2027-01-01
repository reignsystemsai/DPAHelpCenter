// The pre-approval letter as a one-page PDF. The words come from prephub/letter.js, so the page a client sees and the file they send always match.
// The signature is only passed in when the owner finalizes. A look at the letter before that says so where the signature goes.
import "../../../prephub/letter.js";
import { BOLD, LOGO, MEDIUM, REGULAR } from "./letter-assets.mjs";
const { COMPANY, OFFICER, WORDS, day, rows } = globalThis.DpaLetter;
const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));

// What the owner typed, checked. Returns { error } or a clean letter.
export function readLetter(x, today) {
  const words = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\s]+/g, " ").trim().slice(0, n), money = (v) => Number(String(v ?? "").replace(/[$,\s]/g, "") || 0);
  const d = { names: words(x?.names, 80), price: money(x?.price), loan: money(x?.loan), ltv: Math.round((100 - Number(String(x?.down ?? "").replace(/[%\s]/g, "") || NaN)) * 100) / 100, program: words(x?.program, 60), assist: money(x?.assist), property: words(x?.property, 80), down: String(x?.down ?? "").replace(/[%\s]/g, ""), until: String(x?.until || ""), helper: words(x?.helper, 48), home: words(x?.home, 40), ...Object.fromEntries(WORDS.checks.map(([k]) => [k, x?.[k] === true])) };
  if (d.names.length < 3) return { error: "Add the client’s name the way it should read on the letter." };
  if (!Number.isInteger(d.price) || d.price < 20000 || d.price > 5000000) return { error: "Check the purchase price. Use whole dollars." };
  if (!Number.isInteger(d.loan) || d.loan < 10000 || d.loan > d.price * 1.06) return { error: "Check the loan amount. It can’t be more than the price plus the financed fee." };
  if (!(d.ltv > 0 && d.ltv <= 100)) return { error: "Add the down payment as a percent, like 3.5." };
  const base = d.price * d.ltv / 100; if (d.loan > base * 1.04 + 1 || d.loan < base * 0.97) return { error: `With ${Math.round((100 - d.ltv) * 100) / 100}% down on that price, the loan is about $${Math.round(base).toLocaleString("en-US")}. Check the loan amount or the down payment.` };
  if (d.program.length < 2) return { error: "Add the loan program, like “FHA, 30-year fixed”." };
  if (!Number.isInteger(d.assist) || d.assist < 0 || d.assist > 200000) return { error: "Check the down payment / closing cost help. Use whole dollars." };
  if (!d.credit || !d.income || !d.assets) return { error: "Check off the credit report, income and assets once they’re verified. The letter says we reviewed them." };
  const end = Date.parse(d.until + "T12:00:00Z"), now = Date.parse(today + "T12:00:00Z");
  if (!/^\d{4}-\d\d-\d\d$/.test(d.until) || !(end > now) || end > now + 200 * 864e5) return { error: "Pick the date the letter is good until." };
  return d;
}

export async function letterPdf({ PDFDocument, rgb }, fontkit, d, signature) {
  const doc = await PDFDocument.create(), U = 0.75, W = 816, H = 1056, L = 64, R = W - 64; doc.registerFontkit(fontkit);
  const [reg, med, bold] = await Promise.all([REGULAR, MEDIUM, BOLD].map((f) => doc.embedFont(bytes(f), { subset: true }))), logo = await doc.embedPng(bytes(LOGO));
  const C = (h) => rgb(...[0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)), NAVY = C("021124"), GRAY = C("4a5774"), LINE = C("dbe3f0"), RED = C("D22630");
  doc.setTitle("Pre-approval letter" + (signature ? "" : " (not signed)")); doc.setAuthor(COMPANY.name); doc.setCreator("DPA Help Center");
  const p = doc.addPage([W * U, H * U]), width = (t, f, s) => f.widthOfTextAtSize(t, s * U) / U;
  const put = (t, x, y, s, f = reg, color = NAVY) => p.drawText(t, { x: x * U, y: (H - y) * U, size: s * U, font: f, color });
  const right = (t, y, s, f, c) => put(t, R - width(t, f, s), y, s, f, c), rule = (y, x2 = R, color = LINE) => p.drawRectangle({ x: L * U, y: (H - y) * U, width: (x2 - L) * U, height: 0.75, color });
  const wrap = (t, f, s, max) => { const out = [""]; for (const w of t.split(" ")) { const n = out.at(-1) ? out.at(-1) + " " + w : w; if (width(n, f, s) > max && out.at(-1)) out.push(w); else out[out.length - 1] = n; } return out; };
  const fit = (t, f, s, max) => { while (s > 8 && width(t, f, s) > max) s -= 0.5; return s; };
  p.drawRectangle({ x: 0, y: (H - 8) * U, width: W * U, height: 8 * U, color: RED });
  const lh = 138 * logo.height / logo.width; p.drawImage(logo, { x: L * U, y: (H - 54 - lh) * U, width: 138 * U, height: lh * U });
  right(COMPANY.name, 68, 13.5, bold); [`NMLS #${COMPANY.nmls}`, COMPANY.license, `${COMPANY.phone} · ${COMPANY.site}`].forEach((t, i) => right(t, 88 + i * 20, 13.5, reg, GRAY));
  rule(156); put("Pre-Approval Letter", L - 2, 205, 34, med); put(day(d.issued) + (signature ? ` · Letter ${d.no}` : ""), L, 231, 15, reg, GRAY); right("Good until", 207, 13, reg, GRAY); right(day(d.until), 231, 19, bold);
  put("This letter is for", L, 264, 13, bold, RED); put(d.names, L - 1, 296, fit(d.names, bold, 30, R - L), bold);
  let y = 325; for (const t of wrap(WORDS.intro, reg, 15.5, R - L)) { put(t, L, y, 15.5); y += 22; }
  // The terms, two to a line.
  const half = (R - L - 36) / 2; y += -4; rule(y); rows({ ...d, final: true }).forEach(([k, v], i) => { const x = L + (i % 2) * (half + 36); put(k, x, y + 19, 13, reg, GRAY); put(v, x, y + 40, fit(v, bold, 17, half), bold); if (i % 2) { y += 50; rule(y); } });
  y += 27; put("What we verified", L, y, 15, bold); y += 23; let cx = L; for (const [k, t] of WORDS.checks) if (d[k]) { p.drawCircle({ x: (cx + 8) * U, y: (H - y + 5) * U, size: 8 * U, color: C("1b6e36") }); p.drawSvgPath("M-3.4 0 L-1 2.6 L3.6 -2.6", { x: (cx + 8) * U, y: (H - y + 5) * U, scale: U, borderColor: C("ffffff"), borderWidth: 1.7 }); put(t, cx + 23, y, 14.5); cx += 23 + width(t, reg, 14.5) + 26; }
  y += 29; put("Final approval depends on", L, y, 15, bold); y += 21; for (const t of WORDS.needs) { put("•", L + 4, y, 13.5); put(t, L + 19, y, 13.5); y += 19.5; }
  // The signature and the fine print sit at the bottom of the page.
  const fine = wrap(WORDS.fine, reg, 11.5, R - L), f0 = H - 40 - (fine.length - 1) * 17; fine.forEach((t, i) => put(t, L, f0 + i * 17, 11.5, reg, GRAY));
  const s0 = f0 - 90; rule(s0, L + 320, NAVY); put(OFFICER.name, L, s0 + 22, 16, bold); put(`${OFFICER.title} · NMLS #${OFFICER.nmls}`, L, s0 + 42, 13.5, reg, GRAY); put("DPA Help Center", L, s0 + 61, 13.5, reg, GRAY);
  right(COMPANY.phone, s0 + 22, 16, bold); right(COMPANY.email, s0 + 42, 15, bold); right(WORDS.reach, s0 + 61, 13, reg, GRAY);
  if (signature) { const g = signature[0] === 137 ? await doc.embedPng(signature) : await doc.embedJpg(signature), k = Math.min(80 / g.height, 300 / g.width); p.drawImage(g, { x: L * U, y: (H - s0 + 3) * U, width: g.width * k * U, height: g.height * k * U }); }
  else put("Your signature goes on when you finalize", L, s0 - 10, 13.5, reg, C("8490a6"));
  return await doc.save();
}
