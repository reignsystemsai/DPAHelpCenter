import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CALLS, ROAD, STAFF, TEXTS, trackLetter, trackText } from "../manager/home-track.mjs";
import { dpaReadinessSmsSegments } from "../manager/dpa-readiness-templates.mjs";
import { spaceText } from "../manager/text-spacing.mjs";
import { renderTrackEmail } from "../supabase/functions/home-track/email.mjs";
import { trackBrief, trackTools, trackVoicemail } from "../supabase/functions/home-track/calls.mjs";
import { TRACKS } from "../manager/nurture-tracks.mjs";
import { onWho } from "../manager/road.mjs";
const T = "abcdefghijkl", file = { first: "Evan", last: "Smith", phone: "3055550100", city: "Miami", price: 250000, texts: true, emails: true, realtor: "Maria Lopez", in_house: false, papers: [["Photo ID", 1], ["Pay stubs", 0], ["W-2s", 0], ["2025 tax return", 0], ["Bank statements", 0]].map(([label, done]) => ({ label, done: !!done })), book: "dpahelpcenter.com/book?ABC234", docs: "dpahelpcenter.com/papers?" + T, meet: "dpahelpcenter.com/meet/#abcdef12345678", home: "dpahelpcenter.com/my-home?" + T, called: "dpahelpcenter.com/called?" + T };
const files = [file, { ...file, in_house: true, realtor: "Douglas Thompson", meet: "", home: "" }, { ...file, first: "", meet: "", home: "", realtor: null }], datas = [{ due: "2027-01-12", at: "2027-01-28T15:00:00Z", day: "2027-01-28", needs: "your newest bank statement", said: "Friday at 2 PM" }, { at: "2027-01-28T15:00:00Z", needs: "a pay stub", said: "Friday" }];
const clean = t => { assert.doesNotMatch(t, /\{|undefined|null|NaN|Invalid|\bHi ,| ,|,,|—|Doug|Thompson/, t); };
const sql = readFileSync(new URL("../supabase/migrations/20261230260000_home_track.sql", import.meta.url), "utf8");
test("every message reads right for every client, with or without a name, a realtor or a link", () => {
  for (const x of files) for (const d of datas) {
    for (const k of Object.keys(TEXTS)) { const t = spaceText(trackText(k, x, d).body); clean(t); assert.match(t, /^[A-Z]/); assert.ok(dpaReadinessSmsSegments(t).segments <= 5, k + " " + t); }
    for (const k of new Set([...Object.keys(TEXTS), "book5", "disclosure", "week1", "homestead"])) { const e = renderTrackEmail(trackLetter(k, x, d), { address: "30 N Gould St", unsubscribeUrl: "https://www.dpahelpcenter.com/u" }); clean(e.text); clean(e.subject); assert.ok(e.body.length > 20); assert.doesNotMatch(e.body, /dpahelpcenter\.com\/(papers|my-home|book|meet)/); }
    for (const k of Object.keys(CALLS)) { const b = trackBrief({ ...x, touch: k, data: d }, "today"); assert.doesNotMatch(b, /undefined|null|NaN|\{first\}/); clean(trackVoicemail({ ...x, touch: k, data: d })); }
  }
});
test("money messages carry the wire warning, and no message gives wire details", () => { for (const k of ["deposit", "wire"]) assert.match(trackText(k, file, datas[0]).body, /call the title company at a number you know is theirs/); assert.match(CALLS.lastcall(file, datas[0]).goal, /before they wire/); assert.match(trackBrief({ ...file, touch: "depositcall", data: datas[0] }, "now"), /never give, read or confirm wire instructions/); });
test("voicemails and letters never tell someone else a client's news", () => { for (const k of ["approvedcall", "needcall", "depositcall"]) assert.doesNotMatch(CALLS[k](file, datas[0]).mail, /pre-approved|bank statement|escrow/); });
test("everything the database can send has words", () => {
  const made = [...sql.matchAll(/(?:select|union all select) (?:a\.)?lead_id, '([a-z0-9]+):?'[^,]*, (?:'(client|realtor|owner)'|w\.who)(?: who)?, '(sms|email|call)'/g)].map(m => [m[1], m[2], m[3]]); assert.ok(made.length > 30);
  for (const [k, who, ch] of made) if (!who) { assert.ok(STAFF.owner[k] && STAFF.realtor[k], k); } else if (who !== "client") assert.ok(STAFF[who][k], who + k); else if (ch === "call") assert.ok(CALLS[k], k); else if (ch === "sms") assert.ok(TEXTS[k], k); else assert.ok(trackLetter(k, file, datas[0]).paragraphs.length, k);
});
test("the realtor's time is saved only on the calls that ask for it", () => { const n = k => trackTools({ ...file, touch: k }).map(t => t.name); assert.ok(n("approvedcall").includes("save_realtor_time")); assert.ok(!n("lastcall").includes("save_realtor_time")); assert.ok(n("book3").includes("text_booking_link")); assert.ok(!n("meet3").includes("starting_now")); });
test("each step is on one person", () => { assert.equal(ROAD.length, 13); assert.equal(onWho({ step: 4 }), "you"); assert.equal(onWho({ step: 2, booked: null }), "client"); assert.equal(onWho({ step: 5 }), "realtor"); assert.equal(onWho({ step: 10, needs: "x" }), "client"); assert.equal(onWho({ step: 3, papers: [{ done: true }] }), "you"); });
test("the nurture page shows the whole road", () => { const s = TRACKS.find(t => t.id === "home").steps(); assert.equal(s.length, 36); s.forEach(q => clean(q.body)); });
