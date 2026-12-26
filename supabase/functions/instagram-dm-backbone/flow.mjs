import { nextPrepHubWebinar, PREPHUB_TIME_ZONE } from "../../../manager/prephub-webinar-schedule.mjs";

const site = "https://www.dpahelpcenter.com";
export const links = {
  readiness: site + "/ig",
  live: site + "/webinar/prephub-live",
  application: site + "/application/",
  prephub: site + "/prephub",
};

export const states = {
  FL: { name: "Florida", amount: "$35,000", imageSlot: "Florida Hometown Heroes PNG" },
};
export const areas = {
  credit: { label: "Credit", section: "credit" },
  income: { label: "Income & debts", section: "income" },
  work: { label: "Work history", section: "employment" },
  taxes: { label: "Taxes", section: "taxes" },
};
const dateLabel = new Intl.DateTimeFormat("en-US", {
  timeZone: PREPHUB_TIME_ZONE, weekday: "long", month: "long", day: "numeric",
});

export function nextLiveEvent(now = Date.now()) {
  const startsAt = nextPrepHubWebinar(now);
  return { starts_at: new Date(startsAt).toISOString(), date: dateLabel.format(startsAt), url: links.live };
}

export function firstName(value) {
  const name = String(value ?? "").trim().split(/\s+/)[0];
  return /^[\p{L}\p{M}][\p{L}\p{M}'’-]{0,39}$/u.test(name) ? name : "";
}

export function cleanEmail(value, previous = "") {
  const input = String(value ?? "").trim().toLowerCase().replace(/\s+/g, "");
  const last = String(previous ?? "").trim().toLowerCase().replace(/\s+/g, "");
  const joined = /^\.?com$/.test(input) && last.includes("@")
    ? last.replace(/\.(?:c|co|con|com)?$/, "") + ".com"
    : input;
  const candidate = joined.replace(/@gmial(?=\.)/, "@gmail").replace(/@hotmial(?=\.)/, "@hotmail").replace(/\.con$/, ".com");
  return candidate.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(candidate)
    ? candidate : "";
}

const places = {
  FL: /\b(florida|fl|miami(?: beach)?|orlando|tampa|jacksonville|tallahassee|fort lauderdale|west palm beach|st\.? petersburg|kissimmee|boca raton|gainesville|hialeah|sarasota|naples|pensacola|doral|cape coral|clearwater|fort myers|pembroke pines|port st\.? lucie|daytona beach|lakeland|homestead)\b/i,
  GA: /\b(georgia|ga|atlanta|savannah|augusta|macon|marietta|alpharetta|roswell|sandy springs|warner robins|valdosta|kennesaw|decatur|dunwoody|woodstock|peachtree city)\b/i,
};
const otherStates = new Set([
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware",
  "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland",
  "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada",
  "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio",
  "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee",
  "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming",
]);
const yes = /^(?:yes(?: please)?|yeah|yep|absolutely|sure|i am|i'm interested|interested)[.!\s]*$/i;
const no = /^(?:no|no thanks|no, thanks|not really|nope|not interested)[.!\s]*$/i;
export const greetingPattern = /^(?:hi|hey|hello|hi there|good (?:morning|afternoon|evening)|yo)[!.\s👋😊]*$/i;
const helpDoug = /\b(?:talk|speak|connect|chat) (?:with|to) (?:doug|douglas)\b|\b(?:can|could|would|have|ask) (?:doug|douglas) (?:please |to )?(?:call|text|message|reach out|contact)\b/i;
export const timelines = { "2 weeks": 14, "1 month": 30, "3 months": 90, "6+ months": 180 };

export function classify({ stage, message, previousEmail, sharedAd }) {
  const value = String(message ?? "").trim();
  const plain = value.toLowerCase().replace(/[.!]+$/, "").trim();
  if (helpDoug.test(value)) return { route: "handoff" };
  switch (stage) {
    case "hello":
      return { route: sharedAd || greetingPattern.test(value) ? "greet" : "first_question" };
    case "greeting_reply":
      return { route: /^(?:i(?:'m| am) )?(?:good|great|well|fine|okay|ok|doing well|doing good|not bad)(?:[,. ]|$)/i.test(value) ? "state" : "off_script" };
    case "state": {
      if (otherStates.has(plain.replace(/^(?:i(?:'m| am) in|i live in) /, "")) ||
        /^(?:somewhere else|neither|other state|outside (?:florida|georgia)|no)$/i.test(plain)) return { route: "outside" };
      if (/\b(?:not|neither|outside)\b|\?/.test(plain)) return { route: "off_script" };
      const matches = Object.keys(places).filter(state => places[state].test(value));
      if (matches.length === 1 && matches[0] === "GA") return { route: "outside" };
      if (yes.test(value)) return { route: "state_selected", state: "FL" };
      return matches.length === 1 ? { route: "state_selected", state: matches[0] } : { route: "off_script" };
    }
    case "interest":
      return { route: yes.test(value) ? "accept" : "off_script" };
    case "first_live":
    case "timeline_live":
      return /^save my spot$/i.test(plain)
        ? { route: stage === "first_live" ? "readiness" : "wrap" }
        : { route: "off_script" };
    case "readiness":
      if (/^(?:later|not right now|maybe later|not now)$/i.test(plain)) return { route: "later" };
      return { route: /^(?:done|i(?:'m| am) done|i finished|finished|i did it(?: already)?|already did it|ok(?:ay)?|100\s*%?|\d{1,2}\s*%?)$/i.test(plain) ? "ask_email" : "off_script" };
    case "email": {
      const email = cleanEmail(value, previousEmail);
      if (email) return { route: "lookup", email };
      if (/^(?:i (?:won't|don’t|don't|do not) (?:want to )?share(?: my email)?|no|no thanks|prefer not to)$/i.test(plain)) return { route: "manual_score" };
      return { route: value.includes("@") ? "email_retry" : "off_script" };
    }
    case "manual_score":
      return { route: /\b(?:100|\d{1,2})\s*%?(?=$|[\s,.])/.test(value) ? "manual_score_received" : "off_script" };
    case "area": {
      if (/^\.?com$/i.test(plain) && cleanEmail(value, previousEmail)) return { route: "area_repeat" };
      const labels = Object.keys(areas).filter(area => ({
        credit: /^(?:my )?credit(?: score)?$/i, income: /^(?:my )?(?:income(?:\s*(?:&|and)\s*debts?)?|debts?)$/i,
        work: /^(?:my )?(?:work(?: history)?|employment|job)$/i, taxes: /^(?:my )?tax(?:es| returns?)?$/i,
      })[area].test(plain));
      return labels.length === 1 ? { route: "plan", plan: labels[0] } : { route: "off_script" };
    }
    case "timeline":
      return Object.hasOwn(timelines, plain) ? { route: "save_timeline", timeline: plain, days: timelines[plain] } : { route: "off_script" };
    case "wrap":
      return { route: no.test(value) ? "close" : "off_script" };
    case "closed":
    case "handoff":
      return { route: "stop" };
    default:
      return { route: "off_script" };
  }
}
