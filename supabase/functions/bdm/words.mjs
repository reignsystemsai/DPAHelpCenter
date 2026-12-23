// The words realtors read, and the names their links get.
// The permission a BDM or agent gives at their first login. Both lines are saved with their answer, word for word.
export const CONSENT = {
  wording: "Yes, I want to be called and receive text messages",
  details: "From DPA Help Center, about my clients and account. Some calls use Daisy, our AI assistant. Message and data rates may apply. Reply STOP to end texts.",
};
const NEEDS = ["credit", "taxes", "income"];
export function needsText(list) {
  const w = (list || []).map((i) => NEEDS[i]).filter(Boolean);
  return w.length > 1 ? w.slice(0, -1).join(", ") + " and " + w.at(-1) : w[0] || "";
}
const first = (s) => String(s || "").trim().split(/\s+/)[0] || "there";
// Only the reason is shared, never a score, an income or a debt.
export function updateText({ kind, client, needs, own, picked, to }) {
  const hi = `Hi ${first(to.name)}, `, c = first(client), why = needsText(needs), whose = to.bdm && !own ? ` (sent in by ${to.for || "your agent"})` : "";
  if (kind === "prephub") return { subject: `${c} is in PrepHub${why ? ": " + why : ""}`,
    text: `${hi}${c}${whose} came in through ${whose ? "their" : "your"} link and is in PrepHub${why ? " working on " + why : ""}. We're on it. You'll hear from us when ${c} is ready.` };
  if (kind === "ready") return { subject: `${c} is DPA ready`, text: `${hi}your client ${c}${whose} moved to DPA ready. We're connecting them with a DPA Help Center loan officer so we can work toward a full pre-approval.` };
  if (kind === "picked") return { subject: `${c} is pre-approved and yours`, text: `${hi}${c} is pre-approved and assigned to you. You can schedule showings now.` };
  return { subject: `${c} is pre-approved`, text: own ? picked ? `${hi}${c} is pre-approved and assigned to ${picked}, who will schedule showings. You can change it in RealtorLeve.` : `${hi}${c} is pre-approved. Add an active agent in RealtorLeve and we'll assign them.` : `${hi}${c}${whose} is pre-approved. ${whose ? "Showings are next." : "You can schedule showings now."}` };
}
// Pages and folders the website already uses can never be someone's link.
const TAKEN = new Set("a application assets book booking call credit docs dti employment ig info integrations j manager prephub privacy realtor realtors s scripts supabase taxes terms test tests webinar index home admin login lender doug bobby daisy help support www".split(" "));
export function slugFor(name) {
  const p = String(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/\s+/).map((x) => x.replace(/[^a-z0-9]/g, "")).filter(Boolean);
  const f = (p[0] || "agent").slice(0, 20), l = p.length > 1 ? p.at(-1).slice(0, 9) : "";
  const all = [f, l && f + l[0], l && f + l, ...Array.from({ length: 30 }, (_, i) => f + (i + 2))];
  return [...new Set(all.filter((s) => s && s.length > 1 && !TAKEN.has(s)))];
}
