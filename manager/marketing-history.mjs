const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function dailyTrend(container, data, key, format) {
  const days = data.slice(-14);
  const chart = document.createElement("div");
  const caption = document.createElement("small");
  if (!days.length || days.every(day => day[key] == null)) {
    caption.textContent = days.length ? "No synced daily data" : "No daily snapshots yet";
    container.replaceChildren(caption);
    return;
  }

  const max = Math.max(1e-5, ...days.flatMap(day => day[key] == null ? [] : [Number(day[key])]));
  chart.className = "digital-spark";
  chart.setAttribute("role", "img");
  const dailyLabels = [];
  for (const day of days) {
    const bar = document.createElement("span");
    const unknown = day[key] == null;
    const value = Number(day[key]);
    const label = dateLabel.format(new Date(day.day + "T00:00:00Z"));
    const detailedValue = unknown ? "Unavailable" : format.format(value);
    bar.style.setProperty("--bar", unknown ? "0%" : Math.max(3, value / max * 100) + "%");
    bar.title = label + " · " + detailedValue;
    dailyLabels.push(bar.title);
    chart.append(bar);
  }
  chart.setAttribute("aria-label", "Daily snapshots: " + dailyLabels.join(", "));
  caption.textContent = `${days.length} completed days · ${days.at(-1).time_zone.replaceAll("_"," ")}`;
  container.replaceChildren(chart, caption);
}
