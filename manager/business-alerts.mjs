const panel = document.querySelector("[data-business-alerts]");
const tab = document.querySelector('[data-view="self-audit"]');
const status = panel.querySelector("[data-business-alerts-status]");
const items = panel.querySelector("[data-business-alerts-items]");
const refresh = panel.querySelector("[data-business-alerts-refresh]");
const formatDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short",
});

async function loadAlerts() {
  if (!managerSession || refresh.disabled) return;
  refresh.disabled = true;
  try {
    const { data: member, error: memberError } = await supabaseClient.from("manager_members")
      .select("role").eq("user_id", managerSession.user.id).eq("active", true).maybeSingle();
    if (memberError || member?.role !== "owner") {
      panel.hidden = true;
      items.replaceChildren();
      return;
    }
    panel.hidden = false;
    status.textContent = "Loading Business Alerts…";
    const { data, error } = await supabaseClient.from("doug_business_alerts")
      .select("source,summary,next_step,created_at").order("created_at", { ascending: false }).limit(25);
    if (error) throw error;
    items.replaceChildren(...data.map((alert) => {
      const item = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = alert.source + " · " + alert.summary;
      const details = document.createElement("p");
      details.textContent = alert.next_step + " · " + formatDate.format(new Date(alert.created_at)) + " ET";
      item.append(title, details);
      return item;
    }));
    status.textContent = data.length ? "" : "No Business Alerts yet.";
  } catch {
    status.textContent = "Business Alerts are temporarily unavailable.";
  } finally {
    refresh.disabled = false;
  }
}

tab.addEventListener("click", loadAlerts);
refresh.addEventListener("click", loadAlerts);
window.addEventListener("prephub-manager-authenticated", () => {
  if (tab.classList.contains("active")) loadAlerts();
});
if (tab.classList.contains("active")) loadAlerts();
