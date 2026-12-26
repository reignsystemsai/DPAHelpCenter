import { dueWebinarBuildup, dueWebinarReminder, nextPrepHubWebinar, webinarCallNote } from "../../../manager/prephub-webinar-schedule.mjs";

const DAY = 86400000;
const HOUR = 3600000;
const at = value => new Date(value).getTime();
const date = value => new Date(value).toISOString().slice(0, 10);

export function callZone(state, zip) {
  if (state === "GA") return "America/New_York";
  if (state !== "FL") return null;
  const code = String(zip || "").slice(0, 5);
  if (/^325\d\d$/.test(code)) return "America/Chicago";
  // Some 324 ZIPs straddle the time-zone line. Enforce both windows.
  if (/^324\d\d$/.test(code) || !/^3\d{4}$/.test(code)) return "Florida/Conservative";
  return "America/New_York";
}

function local(now, zone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
    weekday: "short", hourCycle: "h23"
  }).formatToParts(now);
  const p = Object.fromEntries(parts.map(({type,value}) => [type,value]));
  return {day: p.year+"-"+p.month+"-"+p.day, hour:Number(p.hour), weekday:p.weekday};
}

function observed(year, month, day) {
  const value = new Date(Date.UTC(year, month - 1, day));
  if (value.getUTCDay() === 6) value.setUTCDate(value.getUTCDate()-1);
  if (value.getUTCDay() === 0) value.setUTCDate(value.getUTCDate()+1);
  return date(value);
}

function weekdayOfMonth(year, month, weekday, nth) {
  const d = new Date(Date.UTC(year, month-1, 1));
  if (nth === -1) {
    d.setUTCMonth(month, 0);
    d.setUTCDate(d.getUTCDate() - (d.getUTCDay()+7-weekday)%7);
  } else d.setUTCDate(1 + (weekday+7-d.getUTCDay())%7 + (nth-1)*7);
  return date(d);
}

export function federalHoliday(day) {
  const y = Number(day.slice(0, 4));
  return [observed(y,1,1),observed(y+1,1,1),weekdayOfMonth(y,1,1,3),
    weekdayOfMonth(y,2,1,3),weekdayOfMonth(y,5,1,-1),observed(y,6,19),
    observed(y,7,4),weekdayOfMonth(y,9,1,1),weekdayOfMonth(y,10,1,2),
    observed(y,11,11),weekdayOfMonth(y,11,4,4),observed(y,12,25)].includes(day);
}

export function callGuard(lead, attempts, now, alternate = false) {
  const zone = callZone(lead.state,lead.zip);
  if (!zone || !lead.voiceAllowed || lead.stopReason || lead.stage === "applied") return "consent_or_stop";
  const zones = zone === "Florida/Conservative" ? ["America/New_York","America/Chicago"] : [zone];
  for (const tz of zones) {
    const today = local(now,tz);
    if (today.hour < 10 || today.hour >= 19 || today.weekday === "Sun" || federalHoliday(today.day)) return "quiet_hours";
    if (attempts.some(t => local(at(t),tz).day === today.day)) return "daily_limit";
  }
  if (now-at(lead.createdAt) < 14*DAY && attempts.length >= 4) return "fourteen_day_limit";
  if (lead.stage === "engaged" && attempts.some(t => now-at(t) < 7*DAY)) return "weekly_limit";
  if (lead.stage === "new" && now-at(lead.createdAt) >= 30*DAY &&
      attempts.some(t => now-at(t) < 30*DAY)) return "monthly_limit";
  if (alternate && attempts.length) {
    const tz = zones[0];
    const last = local(Math.min(...attempts.map(at)),tz);
    if ((last.hour < 14) === (local(now,tz).hour < 14)) return "alternate_daypart";
  }
  return null;
}

const nextVideo = section => ({credit:"credit",dti:"dti",job:"job",taxes:"taxes",documents:"documents",savings:"savings"})[section] ?? "how";

export function plan(lead, now, {scheduleNextEmail=false} = {}) {
  if (lead.archived) return [];
  const created = at(lead.createdAt), age = (now-created)/DAY, pending = [];
  const isDpa=lead.track==="dpa";
  const push = (key, channel, video, due, extras={}) => {
    const upcomingNurture=scheduleNextEmail&&key==="day-2"&&channel==="email";
    if (!Number.isFinite(due)||due>now&&!upcomingNurture||extras.expires&&extras.expires<=now)return;
    const callNote=channel==="call"&&!isDpa ? webinarCallNote(nextPrepHubWebinar(now)) : null;
    pending.push({key,channel,video,due:new Date(due).toISOString(),callNote,...extras});
  };
  if (lead.creditRequestAt) push("doug-credit-"+lead.creditRequestAt,"task",null,at(lead.creditRequestAt));
  if (isDpa) {
    const entered=at(lead.dpaEnteredAt||lead.createdAt);
    const followUp=entered+2*DAY;
    push("dpa-welcome","email","dpa_webinar",entered);
    if (lead.stage === "applied") {
      push("application","email",null,Math.max(at(lead.applicationAt||lead.createdAt),followUp));
    } else {
      push("ready","email","dpa_webinar",followUp);
      if (!lead.handedOff) push("ready-call","call",null,entered,{script:61});
    }
    return pending;
  }

  const buildup=dueWebinarBuildup(now,created);
  if(buildup) push("webinar-live-build-"+buildup.key+"-"+date(buildup.event),"email","prephub_live",buildup.due,{expires:buildup.expires});
  const reminder=dueWebinarReminder(now,created);
  if (reminder && reminder.key!=="7d") {
    const key="webinar-live-"+reminder.key+"-"+date(reminder.event);
    for (const channel of ["email","sms"]) {
      push(key+"-"+channel,channel,"prephub_live",reminder.due,{expires:reminder.expires});
    }
  }
  const recent=nextPrepHubWebinar(now-36*HOUR);
  if(recent<=now&&now<recent+10*60000) push("webinar-live-start-"+date(recent)+"-sms","sms","prephub_live",recent,{expires:recent+10*60000});
  if (lead.stage === "engaged") {
    const activity = at(lead.lastActivity), version = lead.progressKey || "initial";
    const video = nextVideo(lead.section);
    push((lead.sectionCompletedAt ? "completed-" : "engaged-")+version,"email",video,activity,{expires:activity+2*DAY});
    if (lead.score >= 75) push("almost-ready","email","at100",activity);
    // Income and Taxes tracks: only for people who went quiet. Opening PREPHUB, finishing a step or answering us restarts the clock.
    // Each day 3, 10 and 21 email goes to a person once, ever. The monthly one goes at most once a calendar month.
    const quiet=Math.max(activity,at(lead.lastReplyAt||0));
    const help = lead.section==="taxes" ? lead.taxHelp ? null : "taxes-"+(lead.taxesFiled?"copy":"file") : ["dti","job"].includes(lead.section) ? "income-"+lead.section : null;
    if (help) {
      for (const [day,ttl] of [[3,5],[10,7],[21,10]]) push(help+"-"+day,"email",null,quiet+day*DAY,{expires:quiet+(day+ttl)*DAY});
      // Tax season: once a year, January 26 to the end of March, for people who are not already working on it.
      if (lead.section==="taxes") {
        const year=new Date(now).getUTCFullYear(), opens=Date.UTC(year,0,26,15), ends=Date.UTC(year,3,1);
        if (now<ends) push("taxes-season-"+year,"email",null,Math.max(opens,quiet+3*DAY),{expires:ends});
      }
      const cycle=Math.floor((now-quiet)/(30*DAY)), due=quiet+cycle*30*DAY;
      if(cycle>=2) push(help.split("-")[0]+"-month-"+date(due).slice(0,7),"email",null,due,{expires:due+7*DAY});
    }
    const script = ({dti:42,job:43,taxes:44})[lead.section] ?? 60;
    const credit=lead.section==="credit";
    push("stalled-7-"+version,credit?"task":"call",null,quiet+7*DAY,credit?{}:{script});
    push("stalled-14-"+version,credit?"task":"call",null,quiet+14*DAY,credit?{}:{script});
    return pending;
  }
  const legacy = Boolean(lead.legacyAt), start = legacy ? at(lead.legacyAt) : created;
  if (legacy) {
    push("welcome-back","email","intro",start,{expires:start+14*DAY});
    if (lead.welcomeBackSentAt) {
      const due = at(lead.welcomeBackSentAt)+2*DAY;
      push("legacy-call","call",null,due,{script:63,voicemail:true,expires:due+7*DAY});
    }
  } else {
    push("welcome","email","intro",start,{expires:start+2*DAY});
    push("welcome-sms","sms","intro",start,{expires:start+2*DAY});
    push("welcome-call","call",null,start,{script:63,voicemail:true,expires:start+2*DAY});
    if (lead.watchedAt) {
      const watched = at(lead.watchedAt);
      push("watch-no-login","call",null,watched,{script:63,expires:watched+DAY});
    } else push("day-2","email","intro",start+2*DAY,{expires:start+5*DAY});
    push("day-3","call",null,start+3*DAY,{script:63,alternate:true,expires:start+6*DAY});
    push("day-5","email","how",start+5*DAY,{expires:start+10*DAY});
    push("day-10","call",null,start+10*DAY,{script:63,voicemail:true,expires:start+14*DAY});
    for (const [day,video,next] of [[14,"intro",21],[21,"how",30],[30,"pinned_engaged",60]]) {
      push("day-"+day,"email",video,start+day*DAY,{expires:start+next*DAY});
    }
  }
  const month = Math.floor((now-start)/(30*DAY));
  if (month >= 1) {
    const due = start+month*30*DAY;
    if (month <= 6) push("month-call-"+month,"call",null,due,{script:63,expires:due+30*DAY});
    if (legacy || month > 1) push("month-email-"+month,"email",month%2 ? "intro" : "how",due,{expires:due+30*DAY});
  }
  return pending;
}

// People who are working get one PREPHUB progress email every three days at most, never one per step they finish.
const progress = key => /^(?:engaged-|completed-|almost-ready$|income-|taxes-)/.test(key);
export const onlyIfQuiet = key => /^(?:income|taxes)-/.test(key);
// Filed both years? What they told PREPHUB comes first, then what they picked on the website form.
export function filedBoth(saved, assessment) {
  const people = Object.values(saved?.people || {}), years = people.flatMap(p => Object.values(p || {})).filter(y => typeof y?.filed === "boolean");
  if (years.some(y => !y.filed)) return false;
  if (years.length >= 2) return true;
  const asked = assessment?.tax_years_asked || [], filed = assessment?.tax_years_filed || [];
  if (asked.length) return asked.every(y => filed.includes(y));
  return assessment?.tax_return_history === "filed_2_years";
}
export function spaceProgressEmails(planned, old, now) {
  const recent = old.some(t => t.channel === "email" && progress(t.step_key) &&
    ["pending","working","submitted","sent"].includes(t.status) && now-at(t.updated_at) < 3*DAY);
  let open = !recent;
  return planned.filter(j => {
    if (j.channel !== "email" || !progress(j.key) || old.some(t => t.step_key === j.key)) return true;
    const keep = open; open = false; return keep;
  });
}
// Checked again right before sending: did this person come back while the email was waiting?
export const stillQuiet = (key, lead, now) => !onlyIfQuiet(key) || plan(lead, now).some(j => j.key === key);

export const intervals = {DAY,HOUR};
