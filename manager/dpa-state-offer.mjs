const stateCodes = {fl:"FL",florida:"FL",ga:"GA",georgia:"GA"};
const florida = new Set("239 305 321 324 352 386 407 448 561 645 656 689 727 728 754 772 786 813 850 863 904 941 954".split(" "));
const georgia = new Set("229 404 470 478 678 706 762 770 912 943".split(" "));
const stateCode = value => stateCodes[String(value ?? "").trim().toLowerCase()] || null;
const qualifier = "For those who qualify, program rules apply.";

export function resolveDpaOfferState({assessment,zip,phone,state,nurture_state} = {}) {
  assessment ??= {};
  const entered = stateCode(assessment.state);
  const postal = String(zip || assessment.zip || "").trim();
  const zipState = /^(?:32[0-9]|33[0-9]|34[124679])\d{2}(?:-\d{4})?$/.test(postal) ? "FL"
    : /^(?:30[0-9]|31[0-9]|398|399)\d{2}(?:-\d{4})?$/.test(postal) ? "GA" : null;
  if (entered && zipState && entered !== zipState) return null;
  if (entered || zipState) return entered || zipState;
  if (assessment.state || /^\d{5}(?:-\d{4})?$/.test(postal)) return null;

  const source = [assessment.source,assessment.utm_source,assessment.utm_campaign,assessment.campaign,
    assessment.landing_page,assessment.landing_path].filter(Boolean).join(" ");
  const fl = /(?:^|[^a-z0-9])(?:fl|florida)(?:[^a-z0-9]|$)/i.test(source);
  const ga = /(?:^|[^a-z0-9])(?:ga|georgia)(?:[^a-z0-9]|$)/i.test(source);
  if (fl !== ga) return fl ? "FL" : "GA";
  const area = String(phone || "").replace(/\D/g,"").match(/^(?:1)?([2-9]\d{2})[2-9]\d{6}$/)?.[1];
  if (florida.has(area)) return "FL";
  if (georgia.has(area)) return "GA";
  return !source && !postal && !phone ? stateCode(state || nurture_state) : null;
}

export function dpaStateOffer(state) {
  const code = stateCode(state);
  return code === "GA" ? {headline:"Get up to $12,500",qualifier}
    : code === "FL" ? {headline:"Get up to $35,000",qualifier}
    : {headline:"Assistance Starts Here",qualifier:""};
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
  return "DPA Help Center: 100% ready! Credit, Income, Employment, Taxes. " +
    offer + " " + url + " Reply STOP to opt out.";
}
