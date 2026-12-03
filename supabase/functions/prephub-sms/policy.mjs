const HOME = "https://www.dpahelpcenter.com";
export const TEST_PHONE = "+16892828783";
export const HELP_TEXT = "DPA Help Center: For help, call 1-833-302-8953. Reply STOP to opt out.";
export const STOP_TEXT = "DPA Help Center: You’re opted out of texts. Reply START to opt back in. Reply STOP to opt out.";
export const START_TEXT = "DPA Help Center: Your text preference is updated. Reply STOP to opt out.";

export function smsText(kind, firstName) {
  const name = String(firstName || "").match(/^[\p{L}\p{M}’'-]{1,40}$/u) ? firstName : "there";
  const messages = {
    welcome: `welcome to PREPHUB. Your plan is ready here: ${HOME}/prephub/`,
    step: `your PREPHUB preparation checklist has a step waiting. Log in to continue: ${HOME}/prephub/ Reply HELP for help.`,
    live: `PREPHUB Live with Doug starts tonight at 7 PM ET. Join here: ${HOME}/webinar/prephub-live/`,
    callback: "you asked for a callback. Doug's team will call you today from 689-268-1400. Questions? Call 1-833-302-8953.",
  };
  if (!Object.hasOwn(messages, kind)) throw Error("Unknown SMS template");
  return `DPA Help Center: Hi ${name}, ${messages[kind]} Reply STOP to opt out.`;
}

export function smsKeyword(body, providerType) {
  const keyword = String(providerType || body || "").trim().toUpperCase();
  if (["STOP","STOPALL","UNSUBSCRIBE","CANCEL","END","QUIT"].includes(keyword)) return "STOP";
  if (keyword === "START" || keyword === "UNSTOP") return "START";
  if (keyword === "HELP" || keyword === "INFO") return "HELP";
  return "MESSAGE";
}

export function localZone({ zip, state, timezone }) {
  if (typeof timezone === "string" && /^America\/[A-Za-z_]+(?:\/[A-Za-z_]+)?$/.test(timezone)) {
    try { new Intl.DateTimeFormat("en", {timeZone:timezone}); return timezone; } catch {}
  }
  const postal = String(zip || "").trim();
  if (/^(?:325\d\d|324\d\d)$/.test(postal)) return null; // Panhandle ZIPs straddle zones; require a verified zone.
  if (/^(?:30|31|32[0-36789]|33|34)\d{3}$/.test(postal) || /^[A-Z]{2}$/i.test(String(state)) && String(state).toUpperCase()==="GA") return "America/New_York";
  return null;
}

export function deliveryWindow(now, zone) {
  if (!zone) return null;
  const formatter = new Intl.DateTimeFormat("en-US",{timeZone:zone,hourCycle:"h23",hour:"2-digit",minute:"2-digit"});
  const minute = (time) => {
    const part = formatter.format(time).split(":").map(Number);
    return part[0] * 60 + part[1];
  };
  const tick = minute(now);
  if (tick >= 540 && tick < 1200) return now;
  // Walk local time instead of adding 24 hours across a DST change.
  for (let t = Math.floor(now / 60000) * 60000 + 60000; t < now + 26 * 3600000; t += 60000)
    if (minute(t) === 540) return t;
  return null;
}

export async function webhookSignature(token,url,params) {
  const encoder = new TextEncoder();
  const signingKey = await crypto.subtle.importKey("raw",encoder.encode(token),{name:"HMAC",hash:"SHA-1"},false,["sign"]);
  const data = [...new Set(params.keys())].sort().reduce((value,name) =>
    value + [...new Set(params.getAll(name))].sort().map(item=>name+item).join(""),url);
  const signature = await crypto.subtle.sign("HMAC",signingKey,encoder.encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}
