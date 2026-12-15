(function (root) {
  const zone = "America/New_York";
  const fields = new Intl.DateTimeFormat("en-CA", {timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit"});
  const dayString = date => date.toISOString().slice(0, 10);

  function selectedRange(preset, day, now = new Date()) {
    const today = Object.fromEntries(fields.formatToParts(now).map(({type, value}) => [type, value]));
    const through = new Date(`${today.year}-${today.month}-${today.day}T00:00:00Z`);
    if (preset === "day") return day && day <= dayString(through) ? {from: day, through: day} : null;
    if (preset === "yesterday") through.setUTCDate(through.getUTCDate() - 1);
    const from = new Date(through);
    if (preset === "12months") {
      const dayOfMonth = from.getUTCDate();
      from.setUTCDate(1);
      from.setUTCFullYear(from.getUTCFullYear() - 1);
      // Include today and start the day after the equivalent date last year.
      const previousMonthEnd = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0)).getUTCDate();
      from.setUTCDate(Math.min(dayOfMonth, previousMonthEnd) + 1);
    } else if (["7", "14", "30"].includes(preset)) {
      from.setUTCDate(from.getUTCDate() - Number(preset) + 1);
    }
    return {from: dayString(from), through: dayString(through)};
  }

  function install({db}) {
    const el = id => document.getElementById(id);
    const preset = el("prepDateRange"), specific = el("prepSpecificDay");
    const open = el("openPrepSpend"), dialog = el("prepSpendDialog");
    const form = el("prepSpendForm"), from = el("prepSpendFrom"), through = el("prepSpendThrough");
    const amount = el("prepSpendAmount"), message = el("prepSpendStatus"), save = el("savePrepSpend");
    let request = 0, lastFetch = 0, currentReport, currentRange;
    const usd = (value, currency) => new Intl.NumberFormat("en-US", {style:"currency", currency}).format(value);
    const range = () => selectedRange(preset.value, specific.value);

    function render(report) {
      for (const [id, key] of [["Google", "google"], ["Instagram", "instagram"]]) {
        const item = report?.[key];
        const usableSpend = item?.spend != null && !!item.currency;
        const complete = usableSpend && item.days === report.days;
        el(`prep${id}Count`).textContent = item?.leads ?? "—";
        el(`prep${id}Spend`).textContent = usableSpend
          ? usd(item.spend, item.currency) + (complete ? "" : ` (${item.days}/${report.days} days)`)
          : "—";
        el(`prep${id}Cpl`).textContent = complete && item.leads ? usd(item.spend / item.leads, item.currency) : "—";
        el(`prep${id}Spend`).title = item?.synced_at ? "Last synced " + new Date(item.synced_at).toLocaleString("en-US", {timeZone:zone}) + " ET" : "";
      }
      el("prepSharedCount").textContent = report?.shared ?? "—";
      el("prepUnattributedCount").textContent = report?.unattributed ?? "—";
      open.disabled = !report;
    }

    async function refresh(force = false) {
      if (!force && Date.now() - lastFetch < 60000) return;
      lastFetch = Date.now();
      const token = ++request, dates = range();
      if (force) render(null);
      if (!dates) return;
      const {data, error} = await db.rpc("manager_prephub_acquisition", {p_from:dates.from, p_through:dates.through});
      if (token !== request) return;
      currentRange = dates;
      currentReport = error ? null : data;
      render(currentReport);
      el("prepAcquisitionStatus").textContent = error ? "Lead and spend totals are temporarily unavailable." : "";
    }

    preset.disabled = false;
    preset.addEventListener("change", () => {
      specific.hidden = preset.value !== "day";
      specific.max = selectedRange("today").through;
      if (!specific.value) specific.value = specific.max;
      void refresh(true);
    });
    specific.addEventListener("change", () => void refresh(true));
    open.addEventListener("click", () => {
      if (!currentReport || !currentRange) return;
      from.max = through.max = selectedRange("today").through;
      from.value = currentRange.from;
      through.value = currentRange.through;
      amount.value = currentReport.instagram.exact_cents == null ? "" : (currentReport.instagram.exact_cents / 100).toFixed(2);
      message.textContent = "";
      dialog.showModal();
    });
    for (const input of [from, through]) input.addEventListener("change", () => {
      const exact = from.value === currentRange?.from && through.value === currentRange?.through;
      const cents = exact ? currentReport?.instagram.exact_cents : null;
      amount.value = cents == null ? "" : (cents / 100).toFixed(2);
      message.textContent = "";
    });
    el("cancelPrepSpend").addEventListener("click", () => dialog.close());
    form.addEventListener("submit", async event => {
      event.preventDefault();
      save.disabled = true;
      message.textContent = "";
      try {
        const {error} = await db.rpc("manager_save_prephub_instagram_spend", {
          p_from:from.value, p_through:through.value, p_cents:Math.round(Number(amount.value) * 100)
        });
        if (error) { message.textContent = error.message; return; }
        dialog.close();
        await refresh(true);
        el("prepAcquisitionStatus").textContent ||= "Instagram spend saved.";
      } finally {
        save.disabled = false;
      }
    });
    return {refresh};
  }

  const reporting = {selectedRange, install};
  if (typeof module === "object" && module.exports) module.exports = reporting;
  else root.PrepAcquisition = reporting;
})(globalThis);
