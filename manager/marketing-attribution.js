import { metric, refreshWhileVisible } from "./digital-dashboard.mjs";

import { dailyTrend } from "./marketing-history.mjs";

const panel = document.getElementById("marketingAttribution");
const view = document.getElementById("view-marketing");
const refresh = panel.querySelector("#refreshGoogleData");
const status = panel.querySelector("[role='status']");
const lastUpdated = panel.querySelector("[data-google-updated]");
const split = panel.querySelector("[data-source-split]");
const sources = { google: "Google", instagram: "Instagram", direct: "Shared / Direct" };
const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });

function sourceSplit(data) {
  const values = Object.keys(sources).map(key => data[key]);
  if (values.some(value => value == null)) return;
  if (!split.children.length) {
    const bar = document.createElement("div");
    bar.className = "digital-split";
    bar.setAttribute("aria-hidden", "true");
    const labels = document.createElement("div");
    labels.className = "digital-split-labels";
    for (const label of Object.values(sources)) {
      bar.append(document.createElement("span"));
      const entry = document.createElement("span");
      entry.append(label, document.createElement("b"));
      labels.append(entry);
    }
    split.append(bar, labels);
  }
  const total = values.reduce((sum, value) => sum + Number(value), 0);
  const [bar, labels] = split.children;
  values.forEach((value, index) => {
    const share = total ? Number(value) / total : 0;
    bar.children[index].style.setProperty("--share", share * 100 + "%");
    metric(labels.children[index].querySelector("b"), percent.format(share), false);
  });
}

window.loadMarketingAttribution = async function (db, quiet = false) {
  if (refresh.disabled) return;
  refresh.disabled = true;
  if (!quiet) status.textContent = "Checking for the latest synced report…";
  try {
    const [{ data, error }, history] = await Promise.all([
      db.rpc("prephub_marketing_attribution"),
      db.rpc("manager_marketing_trend", { p_days: 30 }),
    ]);
    if (error || !data) throw new Error("Marketing attribution is unavailable.");

    const money = new Intl.NumberFormat("en-US", { style: "currency", currency: data.currency || "USD" });
    const formats = {
      spend: money, clicks: count, impressions: count,
      ctr: percent, cpc: money, cost_per_google_lead: money,
      google: count, instagram: count, direct: count,
    };
    for (const element of panel.querySelectorAll("[data-metric]")) {
      const key = element.dataset.metric;
      metric(element, data[key] == null ? "—" : formats[key].format(data[key]));
    }
    const period = `${data.from} through ${data.through} (${data.time_zone})`;
    panel.querySelector("[data-report-period]").textContent =
      [data.campaign, period, data.includes_partial_day && "Latest day is partial"].filter(Boolean).join(" · ");
    for (const chart of panel.querySelectorAll("[data-trend]")) {
      const key = chart.dataset.trend;
      if (history.error) {
        const caption = document.createElement("small");
        caption.textContent = "Daily history unavailable";
        chart.replaceChildren(caption);
      } else {
        dailyTrend(chart, history.data || [], key, formats[key]);
      }
    }
    sourceSplit(data);

    lastUpdated.textContent = "—";
    lastUpdated.removeAttribute("datetime");
    if (!data.synced_at) {
      status.textContent = "Waiting for the first Google Ads report. PrepHub lead counts are available.";
      return;
    }
    const synced = new Date(data.synced_at);
    lastUpdated.dateTime = data.synced_at;
    lastUpdated.textContent = synced.toLocaleString("en-US", {
      timeZone: data.time_zone, year: "numeric", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short",
    });
    status.textContent = Date.now() - synced.getTime() > 36 * 3600000
      ? "The Google Ads report is overdue."
      : "Showing the latest synced report.";
  } catch {
    status.textContent = "Could not refresh Google data. Try again.";
  } finally {
    refresh.disabled = false;
  }
};

function load(quiet = false) {
  if (managerSession) void window.loadMarketingAttribution(supabaseClient, quiet);
}
refresh.addEventListener("click", () => load());
document.querySelector('[data-view="marketing"]').addEventListener("click", () => load());
refreshWhileVisible(view, () => load(true));

if (view.classList.contains("active")) load(true);
