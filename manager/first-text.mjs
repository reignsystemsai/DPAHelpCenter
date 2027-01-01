// The first text after signup: their readiness score, then book the call. The sender and the Manager both read it from here.
export function firstText(firstName, score, state, link) {
  const name = /^[A-Za-z][A-Za-z '-]{0,24}$/.test(firstName || "") ? firstName.trim() : "";
  const pct = Math.max(0, Math.min(100, Math.round(score)));
  const amount = state === "FL" ? "$35,000" : "";
  const middle = pct >= 100
    ? (amount ? "You could get up to " + amount + " toward your down payment / closing costs." : "You could get help toward your down payment / closing costs.")
    : "You're closer to homeownership than you think, and we want to show you why.";
  return "DPA Help Center: Congrats" + (name ? ", " + name : "") + "!\n\n" + (pct >= 25 ? "Your readiness score is " + pct + "%." : "Your PREPHUB plan is ready.") + "\n\n" + middle + (pct >= 100 ? "\n\nBook your call:\n" : "\n\nOpen your PREPHUB:\n") + link + "\n\nReply STOP to opt out.";
}
