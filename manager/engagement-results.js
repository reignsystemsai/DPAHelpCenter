import { renderEngagementTargets } from "./engagement-targets.mjs";
import { metric, refreshWhileVisible, tiles, trend } from "./digital-dashboard.mjs";

const panel = document.querySelector("#view-engagement");
const marketing = document.querySelector("#view-marketing");
const period = panel.querySelector("select");
const status = panel.querySelector("[data-engagement-status]");
const speed = marketing.querySelector("[data-marketing-speed]");
const speedSection = speed.closest("details");
const marketingSections = [...marketing.querySelectorAll("details[data-digital-section]")]
  .filter(section => section === speedSection || section.querySelector("tbody[data-marketing-ads], tbody[data-marketing-messages], tbody[data-marketing-stalls], tbody[data-marketing-calls], tbody[data-marketing-proposals]"));
const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
const hours = { hour: 1, day: 24, week: 168 };
const versions = new Map();

const formNumber = value => value == null ? "—" : Number(value).toLocaleString("en-US");
const money = (value, currency) => value == null || !currency ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency }).format(Number(value));
const percent = value => value == null ? "—" : formNumber(value) + "%";
const ratio = (amount, total) => amount != null && Number(total) > 0 ? Math.round(Number(amount) * 1000 / Number(total)) / 10 : null;

function table(root, name, rows, error) {
  const prefix = root === panel ? "engagement" : "marketing";
  const body = root.querySelector("[data-" + prefix + "-" + name + "]");
  body.replaceChildren();
  if (!rows.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = body.closest("table").tHead.rows[0].cells.length;
    cell.textContent = error || "Nothing yet";
    return;
  }
  for (const cells of rows) {
    const line = body.insertRow();
    for (const text of cells) line.insertCell().textContent = text ?? "—";
  }
}

function showMetrics(list, values) {
  if (!list.children.length) {
    for (const [label] of values) {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const count = document.createElement("dd");
      term.textContent = label;
      count.dataset.digitalValue = "";
      row.append(term, count);
      list.append(row);
    }
  }
  values.forEach(([, value], index) => {
    metric(list.children[index].querySelector("dd"), typeof value === "string" ? value : formNumber(value));
  });
}

function show(root, report) {
  const messages = report.messages || [];
  const sum = (key, channel) => messages.filter(m => m.channel === channel).reduce((total, m) => total + Number(m[key] || 0), 0);
  const firstFive = ratio(report.contacted_within_five, report.leads);
  if (root === panel) {
    tiles(panel, Object.fromEntries(["leads", "engaged", "applications"].map(key => [key, formNumber(report[key])])));
    const contact = panel.querySelector('[data-metric="contacted_within_five"]');
    metric(contact, formNumber(report.contacted_within_five), firstFive);
    contact.closest(".stat").querySelector(".digital-rate").textContent = firstFive == null ? "" : percent(firstFive) + " of new leads";
    for (const chart of panel.querySelectorAll("[data-trend]")) {
      trend(chart, report[chart.dataset.trend], formNumber, period.value);
    }
    const groups = {
      messages: [["Emails delivered", sum("delivered", "email")], ["Texts delivered", sum("delivered", "sms")]],
      calls: [["Calls placed", report.calls?.placed], ["Call answer rate", percent(ratio(report.calls?.answered, report.calls?.placed))],
        ["Transfers", report.calls?.transfers], ["Average call seconds", report.calls?.mean_seconds]],
      webinar: [["Webinar plays", report.webinar?.plays], ["Average webinar watched", percent(report.webinar?.avg_percent)],
        ["Median last second on incomplete sessions", report.webinar?.median_incomplete_second],
        ["Webinar sessions with a CTA click", report.webinar?.recorded_cta_clicks]],
      manychat: [["ManyChat requests with a lead", report.manychat?.lead_requests], ["ManyChat request errors", report.manychat?.errors]],
      other: [["Past 5 minutes, no contact logged", report.no_contact_after_five], ["Reached 100% in period", report.ready],
        ["Leads seen in PREPHUB", report.prep_logins]],
    };
    for (const [name, values] of Object.entries(groups)) {
      showMetrics(panel.querySelector('[data-engagement-metrics="' + name + '"]'), values);
    }
    panel.querySelector("[data-engagement-source]").textContent =
      (report.meta_connected ? "Meta Ads Insights and Manager records." : "Meta Ads spend is unavailable until the account is connected. Lead totals come from Manager.") +
      " Instagram inbox activity is unavailable. Hourly and multi-day unique reach are omitted where Meta does not report a comparable total.";
  } else {
    showMetrics(speed, [["New leads", report.leads], ["Contacted within 5 minutes", report.contacted_within_five],
      ["Contacted within 5 minutes (% of new leads)", percent(firstFive)], ["Past 5 minutes, no contact logged", report.no_contact_after_five]]);
    marketing.querySelector("[data-marketing-report-status]").textContent = "Past 24 hours";
  }
  table(root, "ads", (report.ad_rows || []).map(ad => [
    ad.campaign_name || ad.campaign, ad.ad_name || ad.ad, money(ad.spend, ad.currency), formNumber(ad.reach), percent(ad.ctr), money(ad.cpc, ad.currency),
    formNumber(ad.leads), money(ad.cpl, ad.currency), formNumber(ad.engaged), money(ad.cost_engaged, ad.currency),
    formNumber(ad.ready), money(ad.cost_ready, ad.currency), formNumber(ad.applications), money(ad.cost_application, ad.currency),
  ]));
  table(root, "messages", messages.map(m => [m.channel, m.template_key, formNumber(m.sent), formNumber(m.delivered), formNumber(m.opened),
    formNumber(m.clicked), formNumber(m.replies), formNumber(m.unsubscribe), formNumber(m.failures)]));
  table(root, "stalls", (report.prep_stalls || []).map(s => [s.section, s.stall, formNumber(s.leads)]));
}

async function refresh(root, quiet = false) {
  if (!managerSession || (quiet && versions.get(root)?.pending)) return;
  const request = { pending: true };
  versions.set(root, request);
  const main = root === panel;
  const output = main ? status : marketing.querySelector("[data-marketing-report-status]");
  const end = new Date();
  const start = new Date(end.getTime() - (main ? hours[period.value] : 24) * 3600000);
  if (!quiet) output.textContent = "Loading results…";
  try {
    const [snapshot, proposals, calls, halfHour] = await Promise.all([
      supabaseClient.rpc("prephub_engagement_report", { p_start: start.toISOString(), p_end: end.toISOString() }),
      supabaseClient.from("prephub_engagement_proposals").select("category,problem,priority,status").order("priority", { ascending: false }).limit(20),
      supabaseClient.from("prephub_engagement_call_reviews").select("call_id,issue,turn_number,quote,evidence_mode").gte("created_at", start.toISOString()).order("created_at", { ascending: false }).limit(20),
      main ? supabaseClient.from("prephub_half_hour_reports").select("metrics->engagement_targets").order("slot_at", { ascending: false }).limit(1).maybeSingle() : null,
    ]);
    if (versions.get(root) !== request) return;
    if (main) renderEngagementTargets(panel.querySelector("[data-engagement-targets]"), halfHour.data?.engagement_targets);
    if (snapshot.error || !snapshot.data) throw new Error();
    output.textContent = day.format(start) + " to " + day.format(end) + " Eastern";
    show(root, snapshot.data);
    table(root, "proposals", (proposals.data || []).map(x => [x.category, x.problem, x.priority, x.status]), proposals.error && "Proposals are temporarily unavailable.");
    table(root, "calls", (calls.data || []).map(x => [x.call_id, x.issue, x.turn_number, x.quote, x.evidence_mode]),
      calls.error && "Transcript reviews are temporarily unavailable.");
  } catch {
    if (versions.get(root) === request) output.textContent = "Results could not load. Try Refresh.";
  } finally {
    request.pending = false;
  }
}

period.addEventListener("change", () => refresh(panel));
panel.querySelector("[data-engagement-refresh]").addEventListener("click", () => refresh(panel));
document.querySelector('[data-view="engagement"]').addEventListener("click", () => refresh(panel));
refreshWhileVisible(panel, () => refresh(panel, true));
const openMarketingReport = () => {
  if (marketingSections.some(section => section.open)) void refresh(marketing, true);
};
for (const section of marketingSections) section.addEventListener("toggle", openMarketingReport);
document.querySelector('[data-view="marketing"]').addEventListener("click", openMarketingReport);
refreshWhileVisible(marketing, openMarketingReport);

if (panel.classList.contains("active")) void refresh(panel, true);
if (marketing.classList.contains("active")) openMarketingReport();
