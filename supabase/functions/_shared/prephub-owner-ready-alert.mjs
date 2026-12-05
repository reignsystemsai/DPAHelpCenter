import { escapeDpaEmail } from "../../../manager/dpa-email-brand.mjs";

const site = "https://www.dpahelpcenter.com";
const defaultOpener = "I saw you reached 100%. Ready to go over your next step?";

export function ownerReadyAlert(lead, workshopId, queuedContent) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workshopId || "")) throw Error("DPA workshop unavailable");
  const workshop = site + "/webinar/" + workshopId;
  const application = site + "/application/";
  const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ").trim().slice(0, 55) || "PREPHUB lead";
  const digits = String(lead.phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const phone = /^[2-9]\d{9}$/.test(digits) ? "+1" + digits : "";
  const state = {FL:"Florida",GA:"Georgia"}[lead.nurture_state] || "State unknown";
  const opener = queuedContent.split(" Opener: ")[1]?.trim() || defaultOpener;
  const contact = phone || "Phone unavailable";
  const headline = name + " · " + contact + " · " + state + " · 100% readiness";
  return {
    text: headline + "\nOpener: " + opener + "\nWorkshop: " + workshop + "\nApplication: " + application,
    html: `<p><strong>${escapeDpaEmail(name)}</strong> · ${phone ? `<a href="tel:${phone}">${phone}</a>` : contact} · ${state} · 100% readiness</p>
      <p>Opener: ${escapeDpaEmail(opener)}</p><p><a href="${workshop}">Workshop</a> · <a href="${application}">Application</a></p>`,
  };
}
