const stateAmounts = new Map([["FL","$35,000"],["FLORIDA","$35,000"],["GA","$12,500"],["GEORGIA","$12,500"]]);
const sections = new Map([
  ["credit","Credit"],["income","Income"],["dti","Income and DTI"],["employment","Employment"],
  ["taxes","Taxes"],["documents","Documents"],["savings","Savings"],
]);
export const personalSlugPattern = /^[a-z]{1,24}-[a-z](?:-[1-9]\d{0,5})?$/;
export function personalSlugStem(firstName,lastName) {
  const letters = value => String(value || "").normalize("NFKD").toLowerCase().replace(/[^a-z]/g,"");
  return (letters(firstName).slice(0,24) || "homebuyer") + "-" + (letters(lastName)[0] || "x");
}

export function renderLeadTextDraft({firstName, selectedState, score, section, slug}) {
  if (typeof slug !== "string" || !personalSlugPattern.test(slug)) throw new Error("A personal application path is required");
  if (!Number.isInteger(score) || score < 0 || score > 100) throw new Error("A valid readiness score is required");
  const name = String(firstName || "").trim().replace(/\s+/g," ");
  const greeting = /^\p{L}[\p{L}\p{M} ’'\-]{0,24}$/u.test(name) ? name : "there";
  const amount = stateAmounts.get(String(selectedState || "").trim().toUpperCase());
  const help = amount
    ? "Good news: you may qualify for up to " + amount + " toward your down payment and closing costs."
    : "Good news: down payment assistance may be available. Check your next step.";
  const next = score === 100 ? "2 · APPLY - Your application (about 10 min) - dpahelpcenter.com/" + slug
    : "2 · PREPHUB - Your preparation plan - dpahelpcenter.com/" + slug;
  const prep = sections.get(section);
  const progress = "You're " + score + "% ready. " + (prep ? "Next up in PREPHUB: " + prep + "." : "Review your PREPHUB plan for your next step.");
  return [
    "Hi " + greeting + ", it's Douglas Thompson with DPA Help Center.",
    score === 100 ? help : progress,
    "1 · WATCH - Getting Started video - dpahelpcenter.com/video",
    next,
    "Questions? Just reply here. Reply STOP to opt out.",
  ].join("\n\n");
}
