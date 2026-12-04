export const DPA_READINESS_REEL_URL = "https://www.instagram.com/reel/Dgb3AwNxzg7/";

const sections = ["Credit", "Income", "Employment", "Taxes"];
const colors = { navy: "#081F5C", red: "#D22630", pale: "#EFF5FF", white: "#fff" };

export const DPA_READINESS_STAGES = Object.freeze({
  ready:   { label: "100% reached", preheader: "Watch the workshop and start your application when you're ready." },
  watched: { label: "Workshop watched", preheader: "Open your personal application to get started." },
  unwatched: { label: "Workshop not watched", preheader: "Here's your workshop and Reel 03." },
  day2: { label: "Application reminder · Day 2", preheader: "Pick up your application where you left off." },
  day5: { label: "Application reminder · Day 5", preheader: "Return to your application and watch Reel 03." },
  submitted: { label: "Application submitted", preheader: "Doug will reach out about next steps." }
});

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

function cleanName(value) {
  return String(value || "there").replace(/\s+/g, " ").trim() || "there";
}

function safeUrl(value) {
  if (typeof value !== "string" || !value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function destinations(context) {
  return {
    workshop: safeUrl(context.workshopUrl),
    application: safeUrl(context.applicationUrl),
    reel: safeUrl(context.reelUrl ?? DPA_READINESS_REEL_URL),
    unsubscribe: safeUrl(context.unsubscribeUrl)
  };
}

function stageCopy(stage, firstName, links) {
  const workshop = ["▶️ Watch the workshop", links.workshop];
  const start = ["📝 Start my application", links.application];
  const resume = ["Resume my application", links.application];
  const reel = ["Reel 03 · Watch. Work. Win.", links.reel];

  switch (stage) {
    case "ready":
      return {
        subject: `🎉 Congratulations, ${firstName}! You reached 100% readiness! 🎊`,
        body: "Watch this short video - it answers your questions and shows you how to start your application.",
        actions: [workshop, start]
      };
    case "watched":
      return {
        subject: "You watched it - now start your application.",
        body: "You watched it - now start your application.",
        actions: [start]
      };
    case "unwatched":
      return {
        subject: "👀 Your workshop is ready",
        body: "Watch the workshop, then check out Reel 03 and comment STARTED when you begin.",
        actions: [workshop, reel]
      };
    case "day2":
      return {
        subject: "⏰ Ready to pick up your application?",
        body: "Hey, just following up - it's been 2 days and we haven't seen your application yet. Pick up where you left off:",
        actions: [resume, workshop]
      };
    case "day5":
      return {
        subject: "⏰ One more reminder about your application",
        body: "Pick up where you left off with your application. Watch Reel 03 and comment STARTED when you begin.",
        actions: [resume, reel]
      };
    case "submitted":
      return {
        subject: "🏡 We received your application",
        body: "Doug will reach out about next steps.",
        actions: []
      };
    default:
      throw new RangeError(`Unknown DPA readiness stage: ${stage}`);
  }
}

function renderButton(label, url, index) {
  const color = index % 2 ? colors.red : colors.navy;
  return `<a href="${escapeHtml(url)}" style="display:inline-block;margin:0 10px 10px 0;padding:11px 16px;border-radius:6px;background:${color};color:white;font-weight:bold;text-decoration:none">${escapeHtml(label)}</a>`;
}

export function renderDpaReadinessEmail(stage, context = {}) {
  const firstName = cleanName(context.firstName);
  const links = destinations(context);
  const { subject, body, actions } = stageCopy(stage, firstName, links);
  const preheader = DPA_READINESS_STAGES[stage].preheader;
  const ctas = actions.filter(([, url]) => url);
  const badge = stage === "ready" ? `
    <div style="padding:18px;background:${colors.pale};border-radius:10px;color:${colors.navy}">
      <div aria-hidden="true" style="font-size:15px;letter-spacing:5px">
        <span style="color:${colors.red}">● ▪</span> <span style="color:${colors.navy}">◆ •</span>
        <span style="color:${colors.red}">◆ ▪</span>
      </div>
      <strong style="display:inline-block;border-radius:999px;padding:6px 13px;background:${colors.navy};color:${colors.white};font-size:18px">100% readiness</strong>
      <p style="margin:14px 0 0">${sections.map(section => `<span style="display:inline-block;padding:4px 12px 4px 0">✅ ${section}</span>`).join("")}</p>
    </div>` : "";
  const brand = context.business || "DPA Help Center";
  const address = context.address ? `<br>${escapeHtml(context.address)}` : "";
  const unsubscribe = links.unsubscribe
    ? `<p style="font-size:12px"><a href="${escapeHtml(links.unsubscribe)}">Unsubscribe</a></p>` : "";
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:580px;margin:0 auto;padding:24px;color:${colors.navy};line-height:1.55">
      <div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preheader)}</div>
      <div style="font-size:12px;letter-spacing:2px;font-weight:bold">DPA HELP CENTER</div>
      <h1 style="font-size:24px;line-height:1.25">${escapeHtml(subject)}</h1>
      ${badge}
      <p>${escapeHtml(body)}</p>
      ${ctas.length ? `<p>${ctas.map(([label, url], i) => renderButton(label, url, i)).join("")}</p>` : ""}
      <p>Doug Thompson<br>DPA Help Center</p>
      <p style="font-size:12px">${escapeHtml(brand)} · NMLS #1577487 · Equal Housing Opportunity${address}</p>
      ${unsubscribe}
    </div>`;
  const plainText = [
    subject,
    stage === "ready" ? sections.map(section => `✅ ${section}`).join("  ") : "",
    body,
    ...ctas.map(([label, url]) => `${label}: ${url}`),
    "Doug Thompson · DPA Help Center",
    `${brand} · NMLS #1577487 · Equal Housing Opportunity`,
    context.address,
    links.unsubscribe ? `Unsubscribe: ${links.unsubscribe}` : ""
  ].filter(Boolean).join("\n\n");
  return { subject, preheader, body, html, text: plainText, ctas };
}

export function renderDpaReadinessSms(stage, context = {}) {
  const links = destinations(context);
  const firstName = cleanName(context.firstName).slice(0, 20);
  const link = (caption, destination) => destination && `${caption} ${destination}`;
  const copy = {
    ready: [`🎉 Congrats, ${firstName}! 100%! Credit/Income/Employment/Taxes.`, link("Watch", links.workshop), link("Apply", links.application)],
    watched: ["You watched it - now start your application.", links.application],
    unwatched: ["👀", link("Workshop", links.workshop), link("Comment STARTED", links.reel)],
    day2: ["⏰ It's been 2 days and we haven't seen your application yet.", link("Resume", links.application)],
    day5: ["⏰ Day 5.", link("Resume", links.application), link("Comment STARTED", links.reel)],
    submitted: ["🏡 Application received. Doug will reach out about next steps."]
  };
  if (!Object.hasOwn(copy, stage)) throw new RangeError(`Unknown DPA readiness stage: ${stage}`);
  const message = parts => `DPA Help Center: ${parts.filter(Boolean).join(" ")} Reply STOP to opt out.`;
  const full = message(copy[stage]);
  if (dpaReadinessSmsSegments(full).segments <= 2) return full;
  // Emoji and non-GSM names trigger smaller UCS-2 segments. Keep both links.
  const short = copy[stage].map(part => part && part.replace(/^[🎉👀⏰🏡] */u, ""));
  if (stage === "ready" && dpaReadinessSmsSegments(message(short)).segments > 2)
    short[0] = "100%! Credit/Income/Employment/Taxes.";
  const compact = message(short);
  if (dpaReadinessSmsSegments(compact).segments > 2)
    throw new RangeError("Readiness SMS exceeds two segments");
  return compact;
}

const gsmBasic = new Set(Array.from("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"));
const gsmExtended = new Set(Array.from("^{}\\[~]|€\f"));

export function dpaReadinessSmsSegments(body) {
  const chars = Array.from(body);
  const unicode = chars.some(char => !gsmBasic.has(char) && !gsmExtended.has(char));
  const units = unicode ? body.length : chars.reduce((count, char) => count + (gsmExtended.has(char) ? 2 : 1), 0);
  const limit = unicode ? 70 : 160;
  return { encoding: unicode ? "UCS-2" : "GSM-7", units, segments: units <= limit ? 1 : Math.ceil(units / (unicode ? 67 : 153)) };
}
