// The text that confirms a call back, and the calendar file behind its link. The link holds only the time, nothing about the person.
const first = (s) => String(s || "").trim().split(/\s+/)[0];
export const callCode = (at) => Math.round(+new Date(at) / 60000).toString(36);
export const callTime = (code) => { const m = /^[a-z0-9]{5,6}$/.test(String(code || "")) ? parseInt(code, 36) : NaN; return m > 29e6 && m < 60e6 ? new Date(m * 60000) : null; };
export function spokenDay(at, now = new Date()) {
  const f = (d, o) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...o }).format(d), key = (d) => f(d, { year: "numeric", month: "numeric", day: "numeric" }), t = new Date(at);
  const day = key(t) === key(now) ? "today" : key(t) === key(new Date(+now + 864e5)) ? "tomorrow" : "";
  return (day ? day + ", " : "") + f(t, { weekday: "long", month: "long", day: "numeric" }) + " at " + f(t, { hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s/g, " ") + " Eastern";
}
export const callbackText = ({ name, at, now }) => `DPA Help Center: Hi ${first(name) || "there"}, your call is set for ${spokenDay(at, now)}. Add it to your calendar: https://www.dpahelpcenter.com/callback/?t=${callCode(at)} Need a different time? Call (833) 302-8953. Reply STOP to opt out.`;
export function callFile(at) {
  const z = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, "");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DPA Help Center//Call//EN", "METHOD:PUBLISH", "BEGIN:VEVENT", "UID:call-" + callCode(at) + "@dpahelpcenter.com", "DTSTAMP:" + z(Date.now()), "DTSTART:" + z(at), "DTEND:" + z(+new Date(at) + 9e5),
    "SUMMARY:Call with DPA Help Center", "DESCRIPTION:We'll call you about your application. Questions? (833) 302-8953", "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Call with DPA Help Center", "TRIGGER:-PT10M", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}
