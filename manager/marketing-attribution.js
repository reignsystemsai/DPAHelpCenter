(() => {
  const panel = document.getElementById("marketingAttribution");
  let request = 0;
  const count = new Intl.NumberFormat("en-US", {maximumFractionDigits: 2});
  const percent = new Intl.NumberFormat("en-US", {style: "percent", maximumFractionDigits: 2});

  window.loadMarketingAttribution = async function (db) {
    const current = ++request;
    const status = panel.querySelector("[role='status']");
    const {data, error} = await db.rpc("prephub_marketing_attribution");
    if (current !== request) return;
    if (error || !data) {
      status.textContent = "Marketing attribution is temporarily unavailable.";
      return;
    }
    const money = new Intl.NumberFormat("en-US", {style: "currency", currency: data.currency || "USD"});
    const formats = {
      spend: money, clicks: count, impressions: count, conversions: count,
      ctr: percent, cpc: money, cost_per_google_lead: money,
      google: count, instagram: count, direct: count,
    };
    panel.querySelectorAll("[data-metric]").forEach(element => {
      const key = element.dataset.metric;
      element.textContent = data[key] == null ? "—" : formats[key].format(data[key]);
    });
    panel.querySelector("[data-report-period]").textContent =
      [data.campaign, `${data.from} through ${data.through} (${data.time_zone})`].filter(Boolean).join(" · ");
    if (!data.synced_at) {
      status.textContent = "Waiting for the first Google Ads report. PrepHub lead counts are available.";
    } else {
      const synced = new Date(data.synced_at);
      const updated = synced.toLocaleString("en-US", {timeZone: data.time_zone});
      status.textContent = Date.now() - synced.getTime() > 36 * 3600000
        ? `Google Ads report is overdue. Last synced ${updated}.`
        : `Google Ads last synced ${updated}.`;
    }
  };
})();
