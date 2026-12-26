// Every word that goes out around a booked call: to Doug, to whoever is taking the call, and to the client.
const site = "https://www.dpahelpcenter.com";
const day = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const hour = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const when = slot => day.format(new Date(slot)).replace(/\u202f/g, " ") + " ET", at = slot => hour.format(new Date(slot)).replace(/\u202f/g, " ") + " ET";
const pretty = phone => String(phone || "").replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
const first = name => { const n = String(name || "").trim().split(/\s+/)[0]; return /^[\p{L}\p{M}’'-]{1,40}$/u.test(n) && n !== "Client" ? n[0].toUpperCase() + n.slice(1) : ""; };
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const link = token => `${site}/calls/#${token}`;

export const takeText = c => `DPA Help Center: New call on your calendar.\n\n${c.name || "Client"}\n${pretty(c.phone)}\n${when(c.slot)}\n\nCan you take it? Tap YES or NO:\n${link(c.token)}`;
export const talkText = c => `DPA Help Center: Did you talk to ${c.name || "your client"}? The call was set for ${at(c.slot)}.\n\n${pretty(c.phone)}\n\nTap YES or NO:\n${link(c.token)}`;
export const missedText = (c, told) => `DPA Help Center: Missed call.\n\n${c.name || "Client"}\n${pretty(c.phone)}\n${when(c.slot)} with ${c.who}\n\n${told ? "We sent them a link to pick a new time." : "We couldn't reach them by text or email. Please call them."}`;

const letter = (subject, lines, button) => ({ subject, text: [...lines, ...(button ? [`${button[0]}: ${button[1]}`] : []), "DPA Help Center"].join("\n\n"),
  html: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;background:#FFFFFF"><div style="max-width:560px;margin:0 auto;padding:28px 22px;font-family:Inter,Arial,sans-serif;font-size:17px;line-height:1.6;color:#021124">${lines.map(l => `<p style="margin:0 0 18px">${esc(l)}</p>`).join("")}${button ? `<p style="margin:26px 0"><a href="${esc(button[1])}" style="display:inline-block;background:#D22630;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:16px;padding:14px 24px;border-radius:6px">${esc(button[0])}</a></p>` : ""}<p style="margin:0;font-size:15px"><strong>DPA Help Center</strong><br>689-268-1400</p></div></body></html>` });
const hi = c => first(c.name) ? `Hi ${first(c.name)},` : "Hi,";
export const soonMail = c => letter(`Your call with ${c.who} is in 15 minutes`, [hi(c), `Your call with ${c.who} is at ${at(c.slot)}, about 15 minutes from now.`, `We’ll call you at ${pretty(c.phone)}. Please keep your phone close and pick up, even if you don’t know the number.`]);
export function movedMessage(c, page, short) {
  const no = c.kind === "declined", why = no ? `${c.who} can’t make your call on ${when(c.slot)}, and we don’t want to leave you waiting.` : `It looks like we missed each other for your call with ${c.who}.`;
  return { ...letter(no ? "Let’s pick a new time for your call" : "We missed each other", [hi(c), why, "Pick a new time that works for you. It takes less than a minute."], ["Pick a new time", page]),
    sms: `${hi(c)} it's DPA Help Center. ${why.replace(/’/g, "'")} Pick a new time here: ${short} Reply STOP to opt out.` };
}
