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
  return "DPA Help Center: Welcome to PREPHUB, " + name + ". " + score + "% ready. Next: " + next + ". " +
    offer.headline + ". " + (offer.qualifier ? offer.qualifier + " " : "") + url + " Reply STOP to opt out.";
}

export function readyJourneySms(state, url) {
  const {headline, qualifier} = dpaStateOffer(state);
  const offer = qualifier ? headline + " " + qualifier.toLowerCase() : headline + ".";
  return "DPA Help Center: 100% ready. " +
    offer + " Get my assistance: " + url + " Reply STOP to opt out.";
}
