(() => {
  const panel = document.getElementById("marketingAttribution");
  const refresh = panel.querySelector("#refreshGoogleData");
  const status = panel.querySelector("[role='status']");
  const lastUpdated = panel.querySelector("[data-google-updated]");
  let request = 0;
  const count = new Intl.NumberFormat("en-US", {maximumFractionDigits: 2});
  const percent = new Intl.NumberFormat("en-US", {style: "percent", maximumFractionDigits: 2});

  window.loadMarketingAttribution = async function (db) {
    const current = ++request;
    refresh.disabled = true;
    status.textContent = "Checking for the latest synced report…";
    try {
      const {data, error} = await db.rpc("prephub_marketing_attribution");
      if (current !== request) return;
      if (error || !data) throw new Error("Marketing attribution is unavailable.");

      const money = new Intl.NumberFormat("en-US", {style: "currency", currency: data.currency || "USD"});
      const formats = {
        spend: money, clicks: count, impressions: count,
        ctr: percent, cpc: money, cost_per_google_lead: money,
        google: count, instagram: count, direct: count,
      };
      panel.querySelectorAll("[data-metric]").forEach(element => {
        const key = element.dataset.metric;
        element.textContent = data[key] == null ? "—" : formats[key].format(data[key]);
      });
      const period = `${data.from} through ${data.through} (${data.time_zone})`;
      panel.querySelector("[data-report-period]").textContent =
        [data.campaign, period, data.includes_partial_day && "Latest day is partial"].filter(Boolean).join(" · ");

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
      if (current === request) status.textContent = "Could not refresh Google data. Try again.";
    } finally {
      if (current === request) refresh.disabled = false;
    }
  };
})();
