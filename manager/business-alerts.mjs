import { makeSection, refreshWhileVisible, tiles } from "./digital-dashboard.mjs";

const panel = document.querySelector("[data-business-alerts]");
const view = document.querySelector("#view-self-audit");
const tab = document.querySelector('[data-view="self-audit"]');
const status = panel.querySelector("[data-business-alerts-status]");
const items = panel.querySelector("[data-business-alerts-items]");
const refresh = panel.querySelector("[data-business-alerts-refresh]");
const formatDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short",
});
const attention = { failed: 3, blocked: 3, approval_needed: 2, hot_lead: 1, phil_reply: 1 };
let ownerSession;
let lastAlerts;

function renderAlerts(alerts) {
  const needsAction = alerts.filter(alert => attention[alert.kind]).length;
  tiles(view, { action: needsAction, info: alerts.length - needsAction });
  if (JSON.stringify(alerts) === lastAlerts) return;
  lastAlerts = JSON.stringify(alerts);
  const sorted = alerts.slice().sort((a, b) =>
    (attention[b.kind] || 0) - (attention[a.kind] || 0) || Date.parse(b.created_at) - Date.parse(a.created_at));
  const grouped = Map.groupBy(sorted, alert => alert.source);
  const sections = [];
  for (const [agent, entries] of grouped) {
    const { section, body } = makeSection("audit-agent-" + agent, agent);
    const list = document.createElement("ul");
    list.className = "digital-alerts";
    for (const alert of entries) {
      const item = document.createElement("li");
      const tag = document.createElement("span");
      tag.className = attention[alert.kind] ? "build-flag" : "build-state";
      tag.textContent = attention[alert.kind] ? "Needs action" : "Info";
      const title = document.createElement("strong");
      title.textContent = alert.summary;
      const details = document.createElement("p");
      details.textContent = alert.next_step + " · " + formatDate.format(new Date(alert.created_at)) + " ET";
      item.append(tag, title, details);
      list.append(item);
    }
    body.append(list);
    sections.push(section);
  }
  items.replaceChildren(...sections);
}

async function loadAlerts(quiet = false) {
  if (!managerSession || refresh.disabled) return;
  refresh.disabled = true;
  try {
    if (ownerSession !== managerSession.user.id) {
      const { data: member, error: memberError } = await supabaseClient.from("manager_members")
        .select("role").eq("user_id", managerSession.user.id).eq("active", true).maybeSingle();
      if (memberError || member?.role !== "owner") {
        panel.hidden = true;
        items.replaceChildren();
        tiles(view, { action: "—", info: "—" });
        lastAlerts = undefined;
        return;
      }
      ownerSession = managerSession.user.id;
    }
    panel.hidden = false;
    if (!quiet) status.textContent = "Loading Business Alerts…";
    const { data, error } = await supabaseClient.from("doug_business_alerts")
      .select("source,summary,next_step,created_at,kind").order("created_at", { ascending: false }).limit(25);
    if (error) throw error;
    renderAlerts(data);
    status.textContent = data.length ? "" : "Nothing yet";
  } catch {
    status.textContent = "Business Alerts are temporarily unavailable.";
  } finally {
    refresh.disabled = false;
  }
}

tab.addEventListener("click", () => loadAlerts());
refresh.addEventListener("click", () => loadAlerts());
refreshWhileVisible(view, () => loadAlerts(true));

if (view.classList.contains("active")) void loadAlerts(true);
