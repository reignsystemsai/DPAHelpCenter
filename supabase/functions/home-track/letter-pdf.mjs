// The pre-approval letter as a one-page PDF. The words come from prephub/letter.js, so the page a client sees and the file they send always match.
// The signature is only passed in when the owner finalizes. A look at the letter before that says so where the signature goes.
import "../../../prephub/letter.js";
import { BOLD, LOGO, MEDIUM, REGULAR } from "./letter-assets.mjs";
const { COMPANY, OFFICER, WORDS, day, rows } = globalThis.DpaLetter;
const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));

// What the owner typed, checked. Returns { error } or a clean letter.
export function readLetter(x, today) {
  const words = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\s]+/g, " ").trim().slice(0, n), money = (v) => Number(String(v ?? "").replace(/[$,\s]/g, "") || 0);
  const d = { names: words(x?.names, 80), price: money(x?.price), loan: money(x?.loan), program: words(x?.program, 60), assist: money(x?.assist), property: words(x?.property, 80), until: String(x?.until || "") };
  if (d.names.length < 3) return { error: "Add the client’s name the way it should read on the letter." };
  if (!Number.isInteger(d.price) || d.price < 20000 || d.price > 5000000) return { error: "Check the purchase price. Use whole dollars." };
  if (!Number.isInteger(d.loan) || d.loan < 10000 || d.loan > d.price * 1.06) return { error: "Check the loan amount. It can’t be more than the price plus the financed fee." };
  if (d.program.length < 2) return { error: "Add the loan program, like “FHA, 30-year fixed”." };
  if (!Number.isInteger(d.assist) || d.assist < 0 || d.assist > 200000) return { error: "Check the down payment / closing cost help. Use whole dollars." };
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
  rule(156); put("Pre-Approval Letter", L - 2, 214, 38, med); put(day(d.issued) + (signature ? ` · Letter ${d.no}` : ""), L, 243, 15, reg, GRAY);
  put("This letter is for", L, 283, 13, bold, RED); put(d.names, L - 1, 318, fit(d.names, bold, 32, R - L), bold);
  let y = 352; for (const t of wrap(WORDS.intro, reg, 16, R - L)) { put(t, L, y, 16); y += 24; }
  y += 2; rule(y); for (const [k, v] of rows({ ...d, final: true })) { put(k, L, y + 26, 15, reg, GRAY); right(v, y + 26, fit(v, bold, 17, R - L - width(k, reg, 15) - 24), bold, NAVY); y += 41; rule(y); }
  y += 34; put("Final approval depends on", L, y, 15, bold); y += 25; for (const t of WORDS.needs) { put("•", L + 4, y, 14.5); put(t, L + 19, y, 14.5); y += 22.5; }
  // The signature and the fine print sit at the bottom of the page.
  const fine = wrap(WORDS.fine, reg, 11.5, R - L), f0 = H - 40 - (fine.length - 1) * 17; fine.forEach((t, i) => put(t, L, f0 + i * 17, 11.5, reg, GRAY));
  const s0 = f0 - 90; rule(s0, L + 320, NAVY); put(OFFICER.name, L, s0 + 22, 16, bold); put(`${OFFICER.title} · NMLS #${OFFICER.nmls}`, L, s0 + 42, 13.5, reg, GRAY); put("DPA Help Center", L, s0 + 61, 13.5, reg, GRAY);
  if (signature) { const g = signature[0] === 137 ? await doc.embedPng(signature) : await doc.embedJpg(signature), k = Math.min(88 / g.height, 300 / g.width); p.drawImage(g, { x: L * U, y: (H - s0 + 3) * U, width: g.width * k * U, height: g.height * k * U }); }
  else put("Your signature goes on when you finalize", L, s0 - 10, 13.5, reg, C("8490a6"));
  return await doc.save();
}
