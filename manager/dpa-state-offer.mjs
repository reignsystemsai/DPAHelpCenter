const stateCodes = {fl:"FL",florida:"FL",ga:"GA",georgia:"GA"};
const florida = new Set("239 305 321 324 352 386 407 448 561 645 656 689 727 728 754 772 786 813 850 863 904 941 954".split(" "));
const georgia = new Set("229 404 470 478 678 706 762 770 912 943".split(" "));
const stateCode = value => stateCodes[String(value ?? "").trim().toLowerCase()] || null;
const qualifier = "For those who qualify, program rules apply.";

// Florida only. Anyone else gets the wording with no state or amount.
const offers = {
  FL: { amount:"$35,000", program:"Florida Hometown Heroes" },
};
export const neutralDpaHeadline = "Down payment assistance starts here";

export function resolveDpaOfferState({assessment,zip,phone} = {}) {
  const selected = stateCode(assessment?.state);
  if (selected) return selected;
  const postal = String(zip || assessment?.zip || "").trim();
  if (/^(?:32[0-9]|33[0-9]|34[124679])\d{2}(?:-\d{4})?$/.test(postal)) return "FL";
  if (/^(?:30[0-9]|31[0-9]|398|399)\d{2}(?:-\d{4})?$/.test(postal)) return "GA";
  const area = String(phone || assessment?.phone || "").replace(/\D/g,"").match(/^(?:1)?([2-9]\d{2})[2-9]\d{6}$/)?.[1];
  if (florida.has(area)) return "FL";
  if (georgia.has(area)) return "GA";
  return null;
}

export function dpaStateOffer(state) {
  const offer = offers[stateCode(state)];
  return offer ? {...offer,headline:"Get up to " + offer.amount,qualifier}
    : {headline:neutralDpaHeadline,qualifier:""};
}

export function dpaOfferSummary(offer) {
  return offer.program
    ? `${offer.headline} toward your down payment / closing costs through ${offer.program}. ${offer.qualifier}`
    : offer.headline + ".";
}

export function prephubPlanSms({firstName,score,section,state,url}) {
  const name = /^[a-z][a-z '-]{0,24}$/i.test(firstName || "") ? firstName : "there";
  const next = {credit:"Credit",dti:"Income & DTI",income:"Income & DTI",job:"Employment",employment:"Employment",
    taxes:"Taxes",documents:"Documents",savings:"Savings"}[section] || "your PREPHUB checklist";
  const offer = dpaStateOffer(state);
  return "DPA Help Center: Welcome to PREPHUB, " + name + ". " + score + "% prepared to be matched. Next: " + next + ". " +
    offer.headline + ". " + (offer.qualifier ? offer.qualifier + " " : "") + url + " Reply STOP to opt out.";
}

export function readyJourneySms(state, url) {
  const {headline, qualifier} = dpaStateOffer(state);
  const offer = qualifier ? headline + " " + qualifier.toLowerCase() : headline + ".";
  return "DPA Help Center: You're prepared to be matched. " +
    offer + " Get my assistance: " + url + " Reply STOP to opt out.";
}

// "Let's talk" first touch for leads who are not 100% ready: book a free 15-minute call.
// Under 640 credit books with a down payment specialist; 640+ books a prep call with a loan officer.
export function letsTalkSms({ firstName, state, url }) {
  const name = /^[a-z][a-z '-]{0,24}$/i.test(firstName || "") ? firstName : "there";
  const offer = offers[stateCode(state)];
  const amount = offer ? "You may qualify for up to " + offer.amount + " toward down payment / closing costs in " + stateCode(state) + ". Rules apply. "
    : "Help toward your down payment / closing costs could get you home. ";
  return "DPA Help Center: " + name + ", let's talk. You're closer than you think! " + amount +
    "Book your free 15-min call: " + url + " Reply STOP to opt out.";
}

export function letsTalkEmailParts({ firstName, state }) {
  const name = /^[\p{L}\p{M}’' -]{1,55}$/u.test(firstName || "") ? firstName.trim() : "";
  const code = stateCode(state), offer = offers[code];
  const where = code === "FL" ? "Florida" : "";
  return {
    subject: (name ? name + ", let" : "Let") + "'s talk homeownership" + (offer ? " – get up to " + offer.amount : ""),
    title: (name ? "Let's talk, " + name + "." : "Let's talk.") + " You're closer than you think.",
    eyebrow: (where ? where + " homebuyers" : "Homebuyers") + " are getting help with their down payment / closing costs, and you could be too.",
    intro: "Let's talk about what you may qualify for and exactly what it takes to get you into your first home.",
    amount: offer ? "Get up to " + offer.amount : "",
    amountNote: offer ? "in " + where + " down payment assistance toward your down payment / closing costs through " + offer.program + ". " + qualifier : "",
    urgency: "One 15-minute call could be the difference between renting another year and getting the keys to your own home.",
    action: "Book your free call now and get the details: what you may qualify for and exactly what to do next.",
    ps: "P.S. Calls fill up fast. Pick your time today while it's open.",
  };
}
