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
// The sample contract, in our own plain words. It is only for trying out the signing. An attorney hasn't written or checked it, and the server won't let a real client sign it.
export const paper = (o: any): { h: string; t: string }[] => { const t = o.terms, h = o.home, seller = t.seller || "the owner of record", cash = t.loan === "Cash"; return [
  ["Buyer, seller and home", `${o.buyer} (Buyer) offers to buy the home at ${h.address}, ${h.city}, ${h.state} ${h.zip || ""} from ${seller} (Seller), along with the land it sits on.`],
  ["Price", `Buyer will pay ${t.price ? usd(t.price) : "______"} for the home. ${cash ? "Buyer is paying cash." : `Part of the price comes from ${t.loan === "FHA" ? "an" : "a"} ${t.loan || "______"} loan${t.down ? ` with ${t.down}% down` : ""}, and the rest is paid at closing.`}`],
  ["Escrow deposit", `Buyer will send ${t.deposit ? usd(t.deposit) : "______"} to the title company within ${t.deposit_days || "___"} days after both sides sign. The title company holds it and counts it toward the price at closing.`],
  ["Title company", t.title ? `${t.title} will hold the deposit, check the title and handle the closing.` : "Buyer and Seller will agree on a title company to hold the deposit, check the title and handle the closing."],
  ...(cash ? [] : [["Loan approval", "Buyer will apply for the loan right away and send the lender what it asks for. If the lender turns Buyer down for this loan after an honest effort, Buyer can cancel in writing before closing and get the deposit back."], ["Appraisal", "The lender will have the home appraised. If it comes in below the price, Buyer and Seller can agree on a new price. If they can't agree, Buyer can cancel in writing and get the deposit back."]]),
  ["Inspection", `Buyer has ${t.inspection_days || "___"} days after both sides sign to inspect the home. Seller will let inspectors in and keep the power and water on. Buyer can cancel in writing for any reason during this time and get the deposit back.`],
  ["Closing costs", t.credit ? `Seller will pay ${usd(t.credit)} toward Buyer's closing costs and down payment help fees, as far as the loan allows. Each side pays its other usual costs.` : "Each side pays its own usual closing costs."],
  ["Title", "Seller will give Buyer clear ownership at closing. If the title search finds a problem, Seller has a fair amount of time to fix it. If it can't be fixed, Buyer can cancel and get the deposit back."],
  ["Home insurance", "Buyer will get a home insurance quote during the inspection period and have coverage in place by closing."],
  ["What stays with the home", `Fixtures stay, including lights, ceiling fans, built-in appliances and window coverings.${t.extras ? ` Seller will also leave: ${t.extras}.` : ""}`],
  ["Condition and walk-through", "Seller will keep the home in the same condition until closing. Buyer can walk through it once more before closing to make sure."],
  ["Closing", `Closing is ${t.closing ? "on " + day(t.closing) : "______"}, or sooner if both sides agree. Buyer gets the keys when closing is done.`],
  ["If someone doesn't follow through", "If Buyer breaks this contract, Seller can keep the deposit. If Seller breaks it, Buyer can get the deposit back or ask a court to make Seller go through with the sale. Both sides will try mediation first."],
  ["Changes and notices", "Any change has to be in writing and signed by both sides. Buyer and Seller can sign electronically, and notices can go by email."],
  ["How long this offer lasts", t.expires ? `This offer ends if Seller hasn't signed by the end of ${day(t.expires)}.` : "Buyer can take this offer back any time before Seller signs."],
].map(([h, t]) => ({ h, t })); };
const safe = (s: any) => String(s ?? "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7e\u00a1-\u00ff]/g, "");
const wrap = (f: any, s: string, size: number, w: number) => { const out: string[] = []; let l = ""; for (const word of safe(s).split(/\s+/)) { const n = l ? l + " " + word : word; if (f.widthOfTextAtSize(n, size) > w && l) { out.push(l); l = word; } else l = n; } if (l) out.push(l); return out; };
// A drawn signature is a list of strokes in a 300 by 100 box. A typed one is their name in italics.
export const MARK = /^(M\d{1,3} \d{1,3}(L\d{1,3} \d{1,3})*)+$/;
const put = (p: any, f: any, sig: any, x: number, y: number, w = 190) => { if (sig.mark) p.drawSvgPath(sig.mark, { x, y: y + w / 3, scale: w / 300, borderColor: N, borderWidth: 2.4, borderLineCap: 1 }); else p.drawText(safe(sig.name), { x, y: y + 8, size: 22, font: f, color: N }); };
const when = (at: string) => new Date(at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "long", timeStyle: "short" }) + " ET";

export async function pages(o: any, signs: any[], base: Uint8Array | null) {
  const pdf = base ? await PDFDocument.load(base, { ignoreEncryption: true }) : await PDFDocument.create(), f = await pdf.embedFont(StandardFonts.Helvetica), b = await pdf.embedFont(StandardFonts.HelveticaBold), it = await pdf.embedFont(StandardFonts.TimesRomanItalic), h = o.home, W = 612, m = 54;
  const at = o.stamp || o.created_at; pdf.setCreationDate(new Date(at)); pdf.setModificationDate(new Date(at)); pdf.setTitle(`Offer for ${safe(h.address)}`); pdf.setProducer(safe(o.brand || "First-Time Homebuyers"));
  let p = pdf.addPage([W, 792]), y = 738; const line = (s: string, size = 11, font = f, color = N, gap = 6) => { for (const l of wrap(font, s, size, W - m * 2)) { if (y < 90) { p = pdf.addPage([W, 792]); y = 738; } y -= size; p.drawText(l, { x: m, y, size, font, color }); y -= gap; } };
  if (base) { line("Signature page", 22, b); y -= 4; line(`For the contract on ${h.address}, ${h.city}, ${h.state} ${h.zip || ""}, on the pages before this one.`, 12, f, G); y -= 12; }
  else {
    line("SAMPLE, NOT A REAL CONTRACT", 11, b, R); line("Offer to buy a home", 24, b); y -= 2; line("This page shows how your contract will look and work. The approved Florida contract takes its place.", 11, f, G); y -= 12;
    line("Home", 10, b, G, 3); line(`${h.address}, ${h.city}, ${h.state} ${h.zip || ""}`, 14, b); y -= 6; line("Buyer", 10, b, G, 3); line(o.buyer, 14, b); y -= 26;
    for (const [k, v] of rows(o)) { p.drawLine({ start: { x: m, y: y + 14 }, end: { x: W - m, y: y + 14 }, thickness: 0.7, color: L }); const l = wrap(f, v, 12, 270); p.drawText(k, { x: m, y: y - 4, size: 11, font: f, color: G }); l.forEach((x, i) => p.drawText(x, { x: 288, y: y - 4 - i * 15, size: 12, font: b, color: N })); y -= 14 + l.length * 15; if (y < 110) { p = pdf.addPage([W, 792]); y = 738; } }
    y -= 26; paper(o).forEach((x, i) => { if (y < 150) { p = pdf.addPage([W, 792]); y = 750; } line(`${i + 1}. ${x.h}`, 12, b, N, 5); line(x.t, 11, f, N, 5); y -= 11; });
  }
  if (y < 340) { p = pdf.addPage([W, 792]); y = 738; } if (!base) line("Signatures", 16, b);
  for (const [who, t] of [["buyer", "Buyer"], ["seller", "Seller"], ["agent", "Buyer's agent"]]) { const s = signs.find((x) => x.who === who); y -= 62; if (s) put(p, it, s, m, y + 2); p.drawLine({ start: { x: m, y }, end: { x: 300, y }, thickness: 1, color: N }); p.drawText(safe(s ? `${t}: ${s.name}${who === "agent" && o.brand ? ", " + o.brand : ""}` : t), { x: m, y: y - 14, size: 10, font: f, color: G }); p.drawText(s ? when(s.at) : "Date", { x: 330, y: y - 14, size: 10, font: f, color: G }); p.drawLine({ start: { x: 330, y }, end: { x: W - m, y }, thickness: 1, color: N }); y -= 22; }
  const buyer = signs.find((x) => x.who === "buyer"), seller = signs.find((x) => x.who === "seller"), first = (s: any) => s ? safe(s.name).split(/\s+/).map((x: string) => x[0]).join("").toUpperCase() : "___", all = pdf.getPages();
  all.forEach((q: any, i: number) => q.drawText(`Buyer ${first(buyer)}   Seller ${first(seller)}   Page ${i + 1} of ${all.length}   ID ${o.id.slice(0, 8)}-${o.version}`, { x: 36, y: 16, size: 8, font: f, color: G }));
  if (buyer && seller) { p = pdf.addPage([W, 792]); y = 738; line("Signing record", 22, b); y -= 6; line(`Offer ${o.id}, version ${o.version}`, 10, f, G); y -= 10; for (const s of signs) { line(`${s.who === "agent" ? "Buyer's agent" : s.who === "buyer" ? "Buyer" : "Seller"}: ${s.name}`, 12, b); line(`Signed ${when(s.at)}`, 11); line(`From ${s.ip || "unknown"}, ${String(s.device || "unknown device").slice(0, 110)}`, 9, f, G); line(`Fingerprint of the pages they saw: ${s.doc_sha}`, 9, f, G); y -= 10; } line("Each person agreed to sign electronically and saw these pages before signing.", 10, f, G); }
  return await pdf.save({ useObjectStreams: false });
}
