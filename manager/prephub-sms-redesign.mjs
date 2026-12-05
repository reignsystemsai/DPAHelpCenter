const stateAmounts = new Map([["FL","$35,000"],["FLORIDA","$35,000"],["GA","$12,500"],["GEORGIA","$12,500"]]);
const sections = new Map([
  ["credit","Credit"],["income","Income"],["dti","Income and DTI"],["employment","Employment"],
  ["taxes","Taxes"],["documents","Documents"],["savings","Savings"],
]);
const trackedLink = /^https:\/\/(?:www\.)?dpahelpcenter\.com\/j\/#[-_A-Za-z0-9]{22}$/;
const preparationEntryLink = /^https:\/\/www\.dpahelpcenter\.com\/prephub\/open\.html#[%A-Za-z0-9_.~-]+$/;

export function renderLeadTextDraft({firstName, selectedState, score, section, videoUrl, nextUrl}) {
  if (typeof videoUrl !== "string" || !trackedLink.test(videoUrl) ||
    typeof nextUrl !== "string" || !(score === 100 ? trackedLink : preparationEntryLink).test(nextUrl)) {
    throw new Error("Trusted PREPHUB video and next-step links are required");
  }
  if (!Number.isInteger(score) || score < 0 || score > 100) throw new Error("A valid readiness score is required");
  const name = String(firstName || "").trim().replace(/\s+/g," ");
  const greeting = /^\p{L}[\p{L}\p{M} ’'\-]{0,24}$/u.test(name) ? name : "there";
  const amount = stateAmounts.get(String(selectedState || "").trim().toUpperCase());
  const help = amount
    ? "Good news: you may qualify for up to " + amount + " toward your down payment and closing costs."
    : "Good news: down payment assistance may be available. Check your next step.";
  const next = score === 100 ? "2 · APPLY - Your application (about 10 min) - " + nextUrl
    : "2 · PREPHUB - Your preparation plan - " + nextUrl;
  const prep = sections.get(section);
  const progress = "You're " + score + "% ready. " + (prep ? "Next up in PREPHUB: " + prep + "." : "Review your PREPHUB plan for your next step.");
  return [
    "Hi " + greeting + ", it's Douglas Thompson with DPA Help Center.",
    score === 100 ? help : progress,
    "1 · WATCH - Getting Started video - " + videoUrl,
    next,
    "Questions? Just reply here. Reply STOP to opt out.",
  ].join("\n\n");
}
