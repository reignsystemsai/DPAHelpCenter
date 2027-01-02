import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// A tiny page, just enough to see what the file shows.
class El { constructor(t) { this.t = t; this.kids = []; this.style = {}; this.attrs = {}; this.isConnected = true; this.classList = { toggle: () => true }; }
  append(...k) { this.kids.push(...k); } setAttribute(k, v) { this.attrs[k] = v; } set innerHTML(v) { this.kids = [new El("span"), new El("i")]; } get firstChild() { return this.kids[0]; }
  after(...k) { this.next = k; } replaceChildren(...k) { this.kids = k; } querySelector(q) { const c = q.replace(/^\./, ""); for (const k of this.kids) { if (k.className === c) return k; const f = k.querySelector?.(q); if (f) return f; } return null; } }
globalThis.window = {}; globalThis.document = { createElement: t => new El(t) };
new Function(readFileSync(new URL("../manager/client-answers.js", import.meta.url), "utf8"))();
const open = async (b, load) => { const s = new El("section"); s.className = "drawer-section"; const box = new El("div"); box.append(s); await window.mountClientAnswers(box, b, load); return s.next.map(z => Object.fromEntries(z.querySelector(".detail-grid").kids.map(d => [d.kids[0].textContent, d.kids[1].textContent]))); };
const b = { dbId: "1", source: "Website", cameIn: "Dec 30", employment: "recent_college_graduate", focus: ["credit", "taxes"], dpaReady: false, assessment: { savings_range: "0", household_size: 6, pay_type: "both", tax_years_filed: [], first_home: "yes", hometown_job: false } };
test("their answers read in plain words", async () => { const [told] = await open(b, async () => ({})); assert.equal(told["Saved toward a home"], "$0"); assert.equal(told["People in the home"], "6+"); assert.equal(told["How they’re paid"], "W-2 and 1099"); assert.equal(told["Taxes filed"], "Didn’t file"); assert.equal(told["Still needs"], "Credit, Taxes"); assert.equal(told["Healthcare, school, first responder or military"], "No"); });
test("a question they never saw says so", async () => { const [told] = await open({ ...b, assessment: {} }, async () => ({})); assert.equal(told["Saved toward a home"], "Not answered"); });
test("what they agreed to is never guessed", async () => { let [, p] = await open(b, async () => ({ call: "terms", text: "no", app: "Stopped on Borrower" })); assert.deepEqual(p, { Calls: "Only when they call us", Texts: "Didn’t agree", Emails: "No record", Application: "Stopped on Borrower" });
  [, p] = await open(b, async () => ({ call: "stopped", text: "stopped", email: "yes" })); assert.equal(p.Calls, "Asked us to stop"); console.warn = () => {}; [, p] = await open(b, async () => { throw Error("x"); }); assert.equal(p.Calls, "Could not load"); });
test("savings picked on a call replaces the old exact amount, and a failed save goes back", async () => {
  const src = readFileSync(new URL("../manager/client-answers.js", import.meta.url), "utf8"), sql = readFileSync(new URL("../supabase/migrations/20270102160000_savings_answer_replaces_amount.sql", import.meta.url), "utf8");
  assert.match(sql, /p_field='saved' then coalesce\(assessment,'\{\}'::jsonb\)-'savings_amount'/); assert.match(src, /await save\(v\); was = v;/);
  const [told] = await open({ ...b, assessment: { savings_range: "5000-10000", savings_amount: 0 } }, async () => ({})); assert.equal(told["Saved toward a home"], "$5,000 to $10,000");
  const [exact] = await open({ ...b, assessment: { savings_range: "5000-10000", savings_amount: 7750 } }, async () => ({})); assert.equal(exact["Saved toward a home"], "$7,750");
});
