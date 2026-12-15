import { escapeDpaEmail } from "../../../manager/dpa-email-brand.mjs";

const ownerEmail = /^drtglobal(?:\+doug(?:75|100))?@gmail\.com$/i;

export function ownerAlertPhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return /^[2-9]\d{9}$/.test(digits) ? "+1" + digits : "";
}

export function suppressOwnerLeadAlert(lead, authorizedOwnerPhone) {
  const phone = ownerAlertPhone(lead.phone);
  const digits = phone.slice(2) || String(lead.phone ?? "").replace(/\D/g, "");
  const cohort = lead.assessment?.test_cohort;
  const owner = phone === authorizedOwnerPhone && ownerEmail.test(String(lead.email ?? "").trim())
    && /^(?:doug|douglas)$/i.test(String(lead.first_name ?? "").trim());
  if (cohort?.kind === "fake" || /^555|^\d{3}555/.test(digits)) return true;
  if (owner) return false;

  const identity = [lead.first_name, lead.last_name, lead.lead_id].join(" ");
  return [cohort?.is_test, lead.assessment?.manychat?.is_test, lead.assessment?.is_test]
    .some(flag => flag === true || flag === "true")
    || /(?:^|[^a-z0-9])(?:test(?:run)?[\s_-]*\d*|qa)(?=$|[^a-z0-9])/i.test(identity)
    || phone === authorizedOwnerPhone;
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function ownerForwardLeadId(job) {
  if (uuid.test(job.lead_id ?? "")) return job.lead_id;
  const prefix = "https://www.dpahelpcenter.com/manager/#sms-thread=";
  const link = job.context?.link;
  const id = typeof link === "string" && link.startsWith(prefix) ? link.slice(prefix.length) : "";
  return uuid.test(id) ? id : null;
}

export function ownerReadyAlert(lead, { workshopClicked, applicationStarted }) {
  const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 80) || "PREPHUB lead";
  const phone = ownerAlertPhone(lead.phone);
  const state = {FL:"Florida",GA:"Georgia"}[lead.nurture_state] || "State unknown";
  const summary = name + " reached 100% (" + state + ")";
  const workshop = workshopClicked ? "Clicked" : "No click recorded";
  const application = applicationStarted ? "Started" : "No start recorded";
  const action = phone ? "Call: " + phone : "Phone unavailable";
  const subject = "Hot lead: " + summary;
  const sms = "Hot lead - " + summary + ". Started application: " + (applicationStarted ? "yes" : "no") + ". " + action;
  const text = subject + "\nReadiness: 100%\nWorkshop: " + workshop + "\nApplication: " + application + "\n" + action;
  const callButton = phone ? `<a href="tel:${phone}" style="display:inline-block;background:#D22630;color:#fff;font-weight:800;text-decoration:none;padding:14px 24px;border-radius:4px">Call ${phone}</a>`
    : "<p>Phone unavailable</p>";
  const html = `<div style="max-width:600px;margin:auto;background:#EFF5FF;color:#081F5C;font-family:Inter,Arial,sans-serif">
    <div style="padding:28px 32px;background:#081F5C;color:#fff">
      <div style="font-size:15px;font-weight:800">DPA HELP CENTER</div>
      <div style="background:#D22630;width:56px;height:2px;margin:16px 0"></div>
      <h1 style="margin:0;font:700 30px Gelasio,Georgia,serif">${escapeDpaEmail(subject)}</h1>
    </div>
    <div style="padding:24px 32px;background:#fff">
      <p><strong>Readiness:</strong> 100%</p>
      <p><strong>Workshop:</strong> ${workshop}</p>
      <p><strong>Application:</strong> ${application}</p>
      ${callButton}
    </div>
  </div>`;
  return {subject, text, html, sms};
}
