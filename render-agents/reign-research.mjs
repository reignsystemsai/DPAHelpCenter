export async function runReignResearch(request, env = process.env, fetcher = fetch) {
  const key = env.BROWSER_KEY_REIGN || env.BROWSER_KEY_CODY;
  const origin = env.REIGN_BROWSER_URL;
  const blocked = summary => ({ status: "blocked", summary, artifact: "" });
  if (!origin || !key) return blocked("My private research browser connection is missing.");

  try {
    const url = new URL("/v1/jobs", origin);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      return blocked("My private research browser address is invalid.");
    }
    const goal = request.replace(/^\s*RESEARCH:\s*/i, "").trim();
    if (!goal) return blocked("I need a research question or a source to look up.");
    const response = await fetcher(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(80_000),
      headers: { "Content-Type": "application/json", "x-browser-agent": "reign", authorization: "Bearer " + key },
      body: JSON.stringify({ goal }),
    });
    if (response.status === 429) return blocked("My private browser was busy. Please retry this research.");
    if (!response.ok) return blocked("My private browser returned HTTP " + response.status + ".");
    const result = await response.json();
    if (result.status === "owner_review") {
      return blocked("My browser paused for owner review. " + String(result.result ?? "").slice(0, 300));
    }
    const sources = Array.isArray(result.sources) ? result.sources.filter(source =>
      typeof source === "string" && /^https:\/\/\S+$/.test(source)).slice(0, 10) : [];
    if (result.status !== "complete" || typeof result.result !== "string" || !result.result.trim() || !sources.length) {
      return blocked("My browser did not return verified research findings.");
    }
    return {
      status: "completed",
      summary: "I returned my research findings and sources to Helix.",
      artifact: "## Research findings for Helix\n\n" + result.result.trim().slice(0, 8_000)
        + "\n\n## Pages read\n\n" + sources.map(source => "- " + source).join("\n").slice(0, 5_000),
    };
  } catch {
    return blocked("I could not reach my private research browser.");
  }
}
