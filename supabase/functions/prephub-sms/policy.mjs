const HOME = "https://www.dpahelpcenter.com";
export const TEST_PHONE = "+16892828783";
export const SMS_SENDER_PHONE = "+16892681400";

export function outboundSmsRecipient(phone) {
  return typeof phone === "string" && /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone)
    && phone !== SMS_SENDER_PHONE && phone.slice(2,5) !== "555" && !/^\+1\d{3}55501\d{2}$/.test(phone);
}
export const HELP_TEXT = "DPA Help Center: For help, call 1-833-302-8953. Reply STOP to opt out.";
export const STOP_TEXT = "DPA Help Center: You’re opted out of texts. Reply START to opt back in. Reply STOP to opt out.";
export const START_TEXT = "DPA Help Center: Your text preference is updated. Reply STOP to opt out.";

export function smsText(kind, firstName) {
  const name = String(firstName || "").match(/^[\p{L}\p{M}’'-]{1,40}$/u) ? firstName : "there";
  const messages = {
    welcome: `welcome to PREPHUB. Your plan is ready here: ${HOME}/prephub/`,
    step: `your PREPHUB preparation checklist has a step waiting. Log in to continue: ${HOME}/prephub/ Reply HELP for help.`,
    live: `PREPHUB Live with Doug starts tonight at 7 PM ET. Join here: ${HOME}/webinar/prephub-live/`,
    callback: "you asked for a callback. Our team will call you today from 689-268-1400. Questions? Call 1-833-302-8953.",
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

export function isOwnerAgentsReport(input) {
  return input.get("From") === TEST_PHONE && input.get("To") === SMS_SENDER_PHONE &&
    /^SM[0-9a-f]{32}$/i.test(input.get("MessageSid") ?? "") && !input.get("OptOutType") &&
    [null, "0"].includes(input.get("NumMedia")) && /^agents[ \t]+report$/i.test((input.get("Body") ?? "").trim());
}

export function agentsReportMessages(report) {
  const messages = [];
  let message = "";
  for (const line of report.split("\n")) {
    const text = line.length > 1500 ? line.slice(0, 1499).replace(/[\uD800-\uDBFF]$/, "") + "…" : line;
    if (message && message.length + text.length + 1 > 1500) {
      messages.push(message);
      message = "";
    }
    message = message ? `${message}\n${text}` : text;
  }
  if (message) messages.push(message);
  return messages;
}

export function localZone({ zip, state, timezone, phone }) {
  if (typeof timezone === "string" && /^America\/[A-Za-z_]+(?:\/[A-Za-z_]+)?$/.test(timezone)) {
    try { new Intl.DateTimeFormat("en", {timeZone:timezone}); return timezone; } catch {}
  }
  const postal = String(zip || "").trim();
  const area=String(phone||"").replace(/\D/g,"").replace(/^1(?=\d{10}$)/,"").slice(0,3);
  if(/^325\d{2}$/.test(postal))return "America/Chicago";
  if(/^324\d{2}$/.test(postal)||(!(postal.length===5)&&/^(?:850|448)$/.test(area)))return "Florida/Conservative";
  if (/^(?:30|31|32[0-36789]|33|34)\d{3}$/.test(postal) || /^[A-Z]{2}$/i.test(String(state)) && String(state).toUpperCase()==="GA") return "America/New_York";
  if(String(state||"").toUpperCase()==="FL")return "America/New_York";
  if(/^(?:239|305|321|352|386|407|561|645|656|689|727|754|772|786|813|863|904|941|954|229|404|470|478|678|706|762|770|912|943)$/.test(area))
    return "America/New_York";
  return null;
}

function observed(date) {
  if (date.getUTCDay() === 0) date.setUTCDate(date.getUTCDate()+1);
  if (date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate()-1);
  return date.toISOString().slice(0,10);
}
function holidays(year) {
  const nth=(month,n)=>new Date(Date.UTC(year,month,1+((1-new Date(Date.UTC(year,month,1)).getUTCDay()+7)%7)+(n-1)*7));
  const lastMay=new Date(Date.UTC(year,5,0));
  lastMay.setUTCDate(lastMay.getUTCDate()-((lastMay.getUTCDay()+6)%7));
  const thanksgiving=new Date(Date.UTC(year,10,1+((4-new Date(Date.UTC(year,10,1)).getUTCDay()+7)%7)+21));
  return new Set([new Date(Date.UTC(year,0,1)),nth(0,3),nth(1,3),lastMay,
    new Date(Date.UTC(year,5,19)),new Date(Date.UTC(year,6,4)),nth(8,1),nth(9,2),new Date(Date.UTC(year,10,11)),
    thanksgiving,new Date(Date.UTC(year,11,25)),new Date(Date.UTC(year+1,0,1))].map(observed));
}
// everyDay: the welcome text answers someone who just signed up, so Sundays and holidays count. The hours never change.
export function deliveryWindow(now, zone, openingHour = 9, everyDay = false) {
  if (!zone) return null;
  if(zone==="Florida/Conservative"){
    let candidate=now;
    for(let step=0;step<8;step++){
      const east=deliveryWindow(candidate,"America/New_York",openingHour,everyDay);
      const central=deliveryWindow(candidate,"America/Chicago",openingHour,everyDay);
      if(east===candidate&&central===candidate)return candidate;
      candidate=Math.max(east??Infinity,central??Infinity);
      if(!Number.isFinite(candidate))return null;
    }
    return null;
  }
  const formatter = new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hourCycle:"h23",hour:"2-digit",minute:"2-digit"});
  const businessDay = time => {
    const p=Object.fromEntries(formatter.formatToParts(time).map(({type,value})=>[type,value]));
    const key=p.year+"-"+p.month+"-"+p.day;
    return {open:everyDay||new Date(key+"T12:00:00Z").getUTCDay()!==0&&!holidays(Number(p.year)).has(key),minute:Number(p.hour)*60+Number(p.minute)};
  };
  const today=businessDay(now);
  if(today.open&&today.minute>=openingHour*60&&today.minute<1200)return now;
  let tick=Math.floor(now/60000)*60000+60000;
  for(;tick<now+5*86400000;tick+=60000){
    const day=businessDay(tick);
    if(day.minute!==openingHour*60)continue;
    if(day.open)return tick;
    tick+=23*3600000-60000;
  }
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
