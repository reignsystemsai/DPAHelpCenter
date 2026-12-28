// @ts-nocheck
// The pages people sign. The sample form is ours and says so on every page. The Florida contract goes in here once we have the license, or an agent adds a filled-in copy.
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
const N = rgb(0.008, 0.067, 0.141), R = rgb(0.824, 0.149, 0.188), G = rgb(0.31, 0.36, 0.47), L = rgb(0.81, 0.84, 0.89);
export const usd = (n: any) => "$" + Number(n).toLocaleString("en-US");
export const LOANS = ["FHA", "Conventional", "VA", "USDA", "Cash"];
const day = (d: string) => new Date(d + "T16:00:00Z").toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric" });
// Every term in plain words, in the order people ask about them. The screens and the page read the same list.
export const rows = (o: any): [string, string][] => { const t = o.terms, x: [string, string | null][] = [["Price", t.price ? usd(t.price) : null], ["Escrow deposit", t.deposit ? `${usd(t.deposit)}${t.deposit_days ? `, due ${t.deposit_days} days after both sides sign` : ""}` : null], ["Loan", t.loan ? `${t.loan}${t.down ? `, ${t.down}% down` : ""}` : null], ["Seller pays toward closing costs", t.credit ? usd(t.credit) : null], ["Inspection period", t.inspection_days ? `${t.inspection_days} days` : null], ["Closing date", t.closing ? day(t.closing) : null], ["Offer good until", t.expires ? day(t.expires) : null], ["Title company", t.title || null], ["Also included", t.extras || null]]; return x.filter((y) => y[1]) as any; };
export const missing = (o: any) => [["price", "price"], ["deposit", "escrow deposit"], ["deposit_days", "days to send the deposit"], ["loan", "loan type"], ["inspection_days", "inspection days"], ["closing", "closing date"]].filter(([k]) => !o.terms[k] && !(k === "loan" && o.terms.loan)).map((x) => x[1]);
const safe = (s: any) => String(s ?? "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7e\u00a1-\u00ff]/g, "");
const wrap = (f: any, s: string, size: number, w: number) => { const out: string[] = []; let l = ""; for (const word of safe(s).split(/\s+/)) { const n = l ? l + " " + word : word; if (f.widthOfTextAtSize(n, size) > w && l) { out.push(l); l = word; } else l = n; } if (l) out.push(l); return out; };
// A drawn signature is a list of strokes in a 300 by 100 box. A typed one is their name in italics.
export const MARK = /^(M\d{1,3} \d{1,3}(L\d{1,3} \d{1,3})*)+$/;
const put = (p: any, f: any, sig: any, x: number, y: number, w = 190) => { if (sig.mark) p.drawSvgPath(sig.mark, { x, y: y + w / 3, scale: w / 300, borderColor: N, borderWidth: 2.4, borderLineCap: 1 }); else p.drawText(safe(sig.name), { x, y: y + 8, size: 22, font: f, color: N }); };
const when = (at: string) => new Date(at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "long", timeStyle: "short" }) + " ET";

export async function pages(o: any, signs: any[], base: Uint8Array | null) {
  const pdf = base ? await PDFDocument.load(base, { ignoreEncryption: true }) : await PDFDocument.create(), f = await pdf.embedFont(StandardFonts.Helvetica), b = await pdf.embedFont(StandardFonts.HelveticaBold), it = await pdf.embedFont(StandardFonts.TimesRomanItalic), h = o.home, W = 612, m = 54;
  const at = o.stamp || o.created_at; pdf.setCreationDate(new Date(at)); pdf.setModificationDate(new Date(at)); pdf.setTitle(`Offer for ${safe(h.address)}`); pdf.setProducer("First-Time Homebuyers");
  let p = pdf.addPage([W, 792]), y = 738; const line = (s: string, size = 11, font = f, color = N, gap = 6) => { for (const l of wrap(font, s, size, W - m * 2)) { if (y < 90) { p = pdf.addPage([W, 792]); y = 738; } y -= size; p.drawText(l, { x: m, y, size, font, color }); y -= gap; } };
  if (base) { line("Signature page", 22, b); y -= 4; line(`For the contract on ${h.address}, ${h.city}, ${h.state} ${h.zip || ""}, on the pages before this one.`, 12, f, G); y -= 12; }
  else {
    line("SAMPLE, NOT A REAL CONTRACT", 11, b, R); line("Offer to buy a home", 24, b); y -= 2; line("This page shows how your contract will look and work. The approved Florida contract takes its place.", 11, f, G); y -= 12;
    line("Home", 10, b, G, 3); line(`${h.address}, ${h.city}, ${h.state} ${h.zip || ""}`, 14, b); y -= 6; line("Buyer", 10, b, G, 3); line(o.buyer, 14, b); y -= 26;
    for (const [k, v] of rows(o)) { p.drawLine({ start: { x: m, y: y + 14 }, end: { x: W - m, y: y + 14 }, thickness: 0.7, color: L }); const l = wrap(f, v, 12, 270); p.drawText(k, { x: m, y: y - 4, size: 11, font: f, color: G }); l.forEach((x, i) => p.drawText(x, { x: 288, y: y - 4 - i * 15, size: 12, font: b, color: N })); y -= 14 + l.length * 15; if (y < 110) { p = pdf.addPage([W, 792]); y = 738; } }
    y -= 14;
  }
  if (y < 330) { p = pdf.addPage([W, 792]); y = 738; }
  for (const [who, t] of [["buyer", "Buyer"], ["seller", "Seller"], ["agent", "Buyer's agent"]]) { const s = signs.find((x) => x.who === who); y -= 62; if (s) put(p, it, s, m, y + 2); p.drawLine({ start: { x: m, y }, end: { x: 300, y }, thickness: 1, color: N }); p.drawText(safe(s ? `${t}: ${s.name}` : t), { x: m, y: y - 14, size: 10, font: f, color: G }); p.drawText(s ? when(s.at) : "Date", { x: 330, y: y - 14, size: 10, font: f, color: G }); p.drawLine({ start: { x: 330, y }, end: { x: W - m, y }, thickness: 1, color: N }); y -= 22; }
  const buyer = signs.find((x) => x.who === "buyer"), seller = signs.find((x) => x.who === "seller"), first = (s: any) => s ? safe(s.name).split(/\s+/).map((x: string) => x[0]).join("").toUpperCase() : "___", all = pdf.getPages();
  all.forEach((q: any, i: number) => q.drawText(`Buyer ${first(buyer)}   Seller ${first(seller)}   Page ${i + 1} of ${all.length}   ID ${o.id.slice(0, 8)}-${o.version}`, { x: 36, y: 16, size: 8, font: f, color: G }));
  if (buyer && seller) { p = pdf.addPage([W, 792]); y = 738; line("Signing record", 22, b); y -= 6; line(`Offer ${o.id}, version ${o.version}`, 10, f, G); y -= 10; for (const s of signs) { line(`${s.who === "agent" ? "Buyer's agent" : s.who === "buyer" ? "Buyer" : "Seller"}: ${s.name}`, 12, b); line(`Signed ${when(s.at)}`, 11); line(`From ${s.ip || "unknown"}, ${String(s.device || "unknown device").slice(0, 110)}`, 9, f, G); line(`Fingerprint of the pages they saw: ${s.doc_sha}`, 9, f, G); y -= 10; } line("Each person agreed to sign electronically and saw these pages before signing.", 10, f, G); }
  return await pdf.save({ useObjectStreams: false });
}
