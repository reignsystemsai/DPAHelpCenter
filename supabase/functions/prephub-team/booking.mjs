// The emails about a booking. Plain and short: what, when, where.
const WHAT = { call: "A call", meeting: "A meeting", showing: "A home showing" };
export function bookingMail(b, to, canceled, esc) {
  const other = to === "client" ? b.realtor : b.client_name, what = WHAT[b.kind], line = `${b.when} (Eastern time)`;
  const title = canceled ? `${what} with ${other} was canceled.` : `${what} with ${other} is booked.`;
  const more = to === "client" ? (canceled ? "You don’t need to do anything. Your realtor will reach out with a new time." : b.kind === "call" ? `${b.realtor} will call you. Keep your phone close.` : "See you there. If the time doesn’t work, call your realtor.") : canceled ? "It’s off your RealtorLeve calendar." : "It’s on your RealtorLeve calendar.";
  return { eyebrow: canceled ? "CANCELED" : "YOU’RE BOOKED", title, preheader: line, subject: canceled ? `Canceled: ${b.kind} with ${other}` : `Booked: ${b.kind} with ${other}, ${b.when}`,
    bodyHtml: `<p>Hi ${esc(String((to === "client" ? b.client : b.realtor) || "there").split(" ")[0])},</p><p><b>${esc(line)}</b>${b.place ? `<br>${esc(b.place)}` : ""}</p><p>${esc(more)}</p>`,
    button: to === "client" ? "Open my PREPHUB" : "See my calendar", url: "https://www.dpahelpcenter.com/prephub/" + (to === "client" ? "" : "?realtor=1"), text: `${title}\n\n${line}${b.place ? "\n" + b.place : ""}\n\n${more}` };
}
