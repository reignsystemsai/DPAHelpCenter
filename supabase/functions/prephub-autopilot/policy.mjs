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

export function readinessJourneySteps(journey, now) {
  const ready = Date.parse(journey.readyAt);
  const watched = Date.parse(journey.watchedAt);
  const opened = Date.parse(journey.openedAt);
  const submitted = Date.parse(journey.submittedAt);
  if (!Number.isFinite(ready) || ready > now) return [];
  if (Number.isFinite(submitted)) return [["submitted", submitted]];
  const steps = [["ready", ready]];
  if (Number.isFinite(watched)) steps.push(["watched", watched]);
  if (!Number.isFinite(watched) && !Number.isFinite(opened)) steps.push(["unwatched", ready + DAY]);
  if (Number.isFinite(opened)) {
    const day2 = opened + 2 * DAY;
    const day5 = opened + 5 * DAY;
    steps.push(now >= day5 ? ["day5", day5] : ["day2", day2]);
  }
  return steps.filter(([, due]) => due <= now);
}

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
  if (isDpa && lead.journey) {
    for (const [step, due] of readinessJourneySteps(lead.journey, now)) {
      const webinar = ["ready", "unwatched", "day2"].includes(step) ? "dpa_webinar" : null;
      push("dpa-journey-" + step, "email", webinar, due);
      // Every text is independently consented, and the shared cap can defer it.
      push("dpa-journey-" + step + "-sms", "sms", step==="day2"?null:webinar, due + 5 * 60000);
    }
    return pending;
  }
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
    push((lead.sectionCompletedAt ? "completed-" : "engaged-")+version,"email",video,activity);
    if (lead.score >= 75) push("almost-ready","email","at100",activity);
    const script = ({credit:41,dti:42,job:43,taxes:44})[lead.section] ?? 60;
    push("stalled-7-"+version,"call",null,activity+7*DAY,{script});
    push("stalled-14-"+version,"call",null,activity+14*DAY,{script});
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

export const intervals = {DAY,HOUR};
