export function reminderText({ piece, state, link }) {
  const offer = { FL: "up to $35,000 in Florida", GA: "up to $12,500 in Georgia" }[state];
  const body = piece === "five_minutes" ? "PREPHUB Live starts in 5 minutes." :
    "PREPHUB Live starts in 1 hour at 7 PM ET. " +
    (offer ? "Learn about " + offer + " toward your down payment / closing costs." : "Learn about down payment assistance.");
  return "DPA Help Center: " + body + " Join: " + link + " Reply STOP to opt out.";
}
