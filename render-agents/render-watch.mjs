const workspaceId = "tea-d8snmpdckfvc73cdvuo0";
const workerIds = { helix: "srv-dcf0e9l6e07s73b4e9i0", reign: "srv-dcf2jat6e07s73bbh7i0" };
const pinnedIds = new Set([
  ...Object.values(workerIds),
  "wfl-dcg81829lscs73bsgrng", // Reign's existing coding workflow
  "wfl-dcg10s0473hc73e64rqg", // Millie
  "wfl-dcf0oul6e07s73b5ketg", // Dot
  "wfl-dcf0oul6e07s73b5kf1g", // Daisy
  "srv-dcgp5bg473hc73b4ngn0", // Private browser
]);

export function isProtected(resource) {
  const name = resource.name.toLowerCase();
  return pinnedIds.has(resource.id) || /^(daisy(?:-|$)|dot(?:-|$)|prephub|dpa|helux-ai-(?:workforce|inbound-calls)$|lifestylesix|lifestyle6)/.test(name)
    || (resource.id.startsWith("wfl-") && resource.buildConfig?.repo === "https://github.com/reignsystemsai/DPAHelpCenter");
}

function inventoryRow(resource) {
  return {
    id: resource.id,
    name: resource.id === workerIds.reign ? "Reign" : resource.id === workerIds.helix ? "Helix" : resource.name,
    kind: resource.id.startsWith("wfl-") ? "workflow" : "service",
    state: resource.suspended === "suspended" ? "suspended" : "available",
    plan: resource.serviceDetails?.plan ?? resource.serviceDetails?.buildPlan ?? null,
    updated_at: resource.updatedAt ?? null,
    protected: isProtected(resource),
  };
}

export function createRenderWatch({ agent, apiKey, queue, fetcher = fetch }) {
  if (!workerIds[agent]) throw new Error("Invalid Render watch agent");
  let eventWindow = Date.now() - 120_000;

  async function request(path, method = "GET") {
    const response = await fetcher(new URL(path, "https://api.render.com"), {
      method, redirect: "error", signal: AbortSignal.timeout(8_000),
      headers: { authorization: "Bearer " + apiKey, accept: "application/json" },
    });
    if (!response.ok) throw new Error("Render returned HTTP " + response.status + " for " + path.split("?")[0]);
    return response.status === 202 || response.status === 204 ? null : response.json();
  }

  async function pageAll(path, key, params) {
    const rows = [];
    let cursor;
    do {
      const search = new URLSearchParams({ ...params, limit: "100" });
      if (cursor) search.set("cursor", cursor);
      const page = await request(path + "?" + search);
      if (!Array.isArray(page) || page.some(row => !row[key])) throw new Error("Invalid Render inventory response");
      rows.push(...page.map(row => row[key]));
      const next = page.at(-1)?.cursor;
      if (next && next === cursor) throw new Error("Render repeated an inventory cursor");
      cursor = next;
    } while (cursor);
    return rows;
  }

  async function resumeApproved() {
    const incident = await queue({ action: "render_watch_claim", agent });
    if (incident.status !== "claimed") return;
    const { resource_id: id, lease, incident_id } = incident;
    const report = outcome => queue({ action: "render_watch_finish", incident_id, lease, outcome });
    if (!/^(srv|crn)-[a-z0-9]+$/.test(id) || id === workerIds[agent]) {
      return report("blocked");
    }
    try {
      const service = await request("/v1/services/" + id);
      if (service.id !== id || service.ownerId !== workspaceId || inventoryRow(service).plan !== incident.plan) {
        return report("blocked");
      }
      if (service.suspended !== "suspended") return report("already_running");
      if (!service.suspenders?.includes("user") || service.suspenders.some(reason => reason !== "user")) {
        return report("blocked");
      }
      await request("/v1/services/" + id + "/resume", "POST");
    } catch (error) {
      console.error(JSON.stringify({ agent_id: agent, event: "render_resume_failed", resource_id: id, error: error.message }));
      return report("retry");
    }
    return report("resume_requested");
  }

  async function watchEvents(services, now) {
    const begin = new Date(Math.max(eventWindow - 60_000, now - 60 * 60_000)).toISOString();
    let failed = false;
    for (let offset = 0; offset < services.length; offset += 6) {
      const batch = await Promise.allSettled(services.slice(offset, offset + 6).map(async service => {
        const events = await pageAll("/v1/services/" + service.id + "/events", "event", { startTime: begin });
        return events.flatMap(event => {
          if (typeof event.id !== "string" || typeof event.type !== "string") return [];
          const type = event.details?.trigger?.envUpdated === true ? "environment_variables_changed" : event.type;
          return [{ id: event.id, type, resource_id: service.id }];
        });
      }));
      const events = batch.flatMap(result => result.status === "fulfilled" ? result.value : []);
      failed ||= batch.some(result => result.status === "rejected");
      for (let index = 0; index < events.length; index += 40) {
        await queue({ action: "render_watch_events", events: events.slice(index, index + 40) });
      }
    }
    if (!failed) eventWindow = now;
  }

  async function watchWorkflowVersions(workflows) {
    for (let offset = 0; offset < workflows.length; offset += 6) {
      const batch = await Promise.allSettled(workflows.slice(offset, offset + 6).map(async workflow => {
        const params = new URLSearchParams({ ownerId: workspaceId, workflowID: workflow.id, limit: "1" });
        const versions = await request("/v1/workflowversions?" + params);
        if (!Array.isArray(versions)) throw new Error("Invalid Render workflow versions response");
        const version = versions[0]?.workflowVersion;
        if (!version || version.workflowId !== workflow.id || !version.id || !version.status) return [];
        return [{ id: version.id + "-" + version.status, type: "workflow_version_" + version.status, resource_id: workflow.id }];
      }));
      const events = batch.flatMap(result => result.status === "fulfilled" ? result.value : []);
      if (events.length) await queue({ action: "render_watch_events", events });
      for (const result of batch) {
        if (result.status === "rejected") console.error(JSON.stringify({ agent_id: agent, event: "render_watch_error", error: result.reason.message }));
      }
    }
  }

  return async function watch() {
    if (!apiKey) return { status: "credential_missing" };
    const now = Date.now();
    const inventory = await Promise.allSettled([
      pageAll("/v1/services", "service", { ownerId: workspaceId, includePreviews: "true" }),
      pageAll("/v1/workflows", "workflow", { ownerId: workspaceId }),
    ]);
    const observed = await Promise.allSettled(inventory.map((result, index) => {
      if (result.status !== "fulfilled") return Promise.reject(result.reason);
      const resources = result.value.map(inventoryRow);
      return queue({ action: "render_watch_observe", agent, kind: index === 0 ? "service" : "workflow", resources });
    }));
    const recovery = await Promise.allSettled([resumeApproved(),
      ...(inventory[0].status === "fulfilled" ? [watchEvents(inventory[0].value.filter(isProtected), now)] : []),
      ...(inventory[1].status === "fulfilled" ? [watchWorkflowVersions(inventory[1].value.filter(isProtected))] : []),
    ]);
    for (const result of [...observed, ...recovery]) {
      if (result.status === "rejected") console.error(JSON.stringify({ agent_id: agent, event: "render_watch_error", error: result.reason.message }));
    }
    return { status: observed.every(result => result.status === "fulfilled") ? "checked" : "partial",
      resources: observed.flatMap(result => result.status === "fulfilled" ? [result.value.count ?? 0] : []).reduce((sum, count) => sum + count, 0) };
  };
}
