(function (root, factory) {
  const model = factory();
  if (typeof module === "object" && module.exports) module.exports = model;
  else root.PrepCrm = model;
})(globalThis, () => {
  const groups = [
    {name: "new", label: "New / Not Engaged", color: "#D22630"},
    {name: "preparation", label: "Engaged / Preparation", color: "#0B2145"},
    {name: "dpa", label: "DPA Ready", color: "#22a06b"}
  ];
  const tracks = [
    {key: "credit", label: "Credit", aliases: ["credit", "credit_review"], answer: "credit_640_plus"},
    {key: "income", label: "Income & debts", aliases: ["income", "dti", "income_review", "dti_review"], answer: "income_70k_plus"},
    {key: "employment", label: "Job history", aliases: ["job", "employment", "work_history", "employment_review"], answer: "job_history_2yrs"},
    {key: "taxes", label: "Taxes", aliases: ["tax", "taxes", "taxes_review"], answer: "tax_returns_2yrs"}
  ];
  const isNo = value => value === false || /^no$/i.test(String(value));
  const leadTracks = lead => tracks.filter(track =>
    track.aliases.some(alias => lead.intakeFocus.includes(alias)) || isNo(track.key === "credit" ? lead.assessment.credit_ready ?? lead.assessment[track.answer] : lead.assessment[track.answer]));

  function progress(lead) {
    const score = Number(lead.readinessScore ?? lead.intakeScore) || 0;
    const sections = lead.crmFacts?.sections ?? {};
    const known = tracks.filter(track => sections[track.key] === 0 || sections[track.key] === 25);
    const ready = known.length === tracks.length ? known.filter(track => sections[track.key] === 25).length * 25 : score;
    return {score: ready, sections};
  }

  function automaticGroup(lead) {
    if (progress(lead).score === 100) return "dpa";
    return lead.claimedAt || lead.crmFacts?.login ? "preparation" : "new";
  }

  function groupFor(lead) {
    const stage = automaticGroup(lead);
    return lead.crmMove?.atStage === stage && groups.some(group => group.name === lead.crmMove.group)
      ? lead.crmMove.group : stage;
  }

  function checkpoint(lead, task) {
    const stage = automaticGroup(lead);
    if (stage === "new") return "Log in to PrepHub";
    if (stage === "dpa") return "Preparation complete · DPA handoff";
    const {sections} = progress(lead);
    const plan = task?.preparation_plan;
    const track = tracks.find(t => sections[t.key] === 0 ||
      sections[t.key] !== 25 && leadTracks(lead).includes(t));
    if (!track) return "Review remaining PrepHub sections";
    return trackCheckpoint(lead, track, plan);
  }

  function trackCheckpoint(lead, track, plan) {
    const {sections, score} = progress(lead);
    if (sections[track.key] === 25 || score === 100) return "Complete";
    if (sections[track.key] !== 0 && !leadTracks(lead).includes(track)) return "—";
    if (automaticGroup(lead) === "new") return "Awaiting login";
    const facts = lead.crmFacts;
    if (track.key === "credit" && facts) {
      const credit = facts.credit || {};
      if (!credit.path) return "Credit · Choose paid, outside, or free plan";
      if (credit.path === "paid") {
        if (!credit.partner) return "Credit · Connect with the plan partner";
        if (!credit.started) return "Credit · Start the paid plan";
        return "Credit · Check plan progress and confirm middle FICO";
      }
      if (credit.path === "outside") return credit.check_back
        ? "Credit · Follow up on outside plan (" + credit.check_back + ")"
        : "Credit · Set an outside-plan check-in";
      if (!credit.reports) return "Credit · Upload all three bureau reports";
      if (!credit.reviewed) return "Credit · Analyze reports for discrepancies";
      if (!credit.disputes && !credit.tracking) return "Credit · Review dispute options if needed";
      return "Credit · Track progress and confirm middle FICO";
    }
    if (track.key === "income" && facts) {
      if (!facts.income_entered) return "Income · Enter household income";
      if (!facts.debts_confirmed) return "Income · Add and confirm monthly debts";
      if (!facts.housing_entered) return "Income · Enter estimated housing payment";
      return "Income · Review estimated DTI and save numbers";
    }
    if (track.key === "employment" && facts) return facts.employment_entered
      ? "Job history · Review gaps and save history"
      : "Job history · Enter two years of employers and dates";
    if (track.key === "taxes" && facts) {
      if (facts.tax_filing_status === "pending") return "Taxes · Follow up on an unfiled return";
      if (facts.tax_filing_status === "started") return "Taxes · Finish confirming filed years, upload returns and save";
      return "Taxes · Confirm filing status for the last two years";
    }
    const planTrack = {credit: "Credit", income: "Income / DTI", employment: "Work History", taxes: "Taxes"}[track.key];
    const steps = plan?.area === planTrack ? plan.steps : [];
    const next = steps?.find(step => step.id !== "access" &&
      !["recorded", "client_reported", "saved_complete"].includes(step.status));
    if (next && track.key !== "taxes") return next.title;
    if (track.key === "taxes") return "Taxes · Confirm filed years and upload both returns";
    return {credit: "Credit · Review Credit Journey progress", income: "Income · Enter income, debts and housing payment",
      employment: "Job history · Enter two years of employment and explain gaps"}[track.key];
  }

  return {groups, tracks, leadTracks, progress, automaticGroup, groupFor, checkpoint, trackCheckpoint};
});
