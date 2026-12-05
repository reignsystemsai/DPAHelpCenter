const timestamp = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short",
});

export function renderEngagementTargets(panel, snapshot) {
  const summary = panel.querySelector("[data-targets-summary]");
  const body = panel.querySelector("tbody");
  body.replaceChildren();
  if (!snapshot?.targets?.length) {
    summary.textContent = "Target results will appear with the next 30-minute report.";
    return;
  }

  summary.textContent = snapshot.scope + " Through " + timestamp.format(new Date(snapshot.ends_at)) + " ET.";
  for (const metric of snapshot.targets) {
    const row = body.insertRow();
    for (const value of [metric.label, metric.current, metric.target]) row.insertCell().textContent = value;
  }
}
