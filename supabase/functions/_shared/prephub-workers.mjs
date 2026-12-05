const repo = "reignsystemsai/DPAHelpCenter";
const web = "https://github.com/" + repo;
const api = "https://api.github.com/repos/";
const workers = ["Mason", "Nova", "Iris", "Dex", "Ledger", "Gate", "Doug"];
const states = ["To do", "Building", "Live", "Verified", "Blocked"];
const workerLabel = name => "worker: " + name.toLowerCase();
const labels = issue => issue.labels.map(label => label.name.toLowerCase());
const boardStatus = (issue, status) =>
  issue.status?.name?.toLowerCase() === status || labels(issue).includes("status: " + status);
const pullUrl = "https://github.com/(reignsystemsai/(?:DPAHelpCenter|helux-ai-workforce|helux-ai-inbound-calls))/pull/(\\d+)";
const key = (repository, number) => repository.toLowerCase() + "#" + number;
const pullKey = pull => key(pull.base.repo.full_name, pull.number);

function issueLinks(issue) {
  const links = issue.body?.match(/^## Links\s*\n([\s\S]*?)(?=\n\s*\n|(?![\s\S]))/m)?.[1] || "";
  return [...links.matchAll(new RegExp(pullUrl, "gi"))].map(([, repository, number]) => ({
    repository, number: Number(number),
  }));
}

function closingIssues(pull) {
  const repository = pull.base.repo.full_name.toLowerCase();
  const references = (pull.body || "").matchAll(
    /\b(?:clos(?:e[sd]?|ing)|fix(?:e[sd])?|resolv(?:e[sd]?|ing))\s+(?:(?:https:\/\/github\.com\/reignsystemsai\/DPAHelpCenter\/issues\/|reignsystemsai\/DPAHelpCenter#)|(\#))(\d+)\b/gi,
  );
  return new Set([...references].filter(([, local]) => !local || repository === repo.toLowerCase())
    .map(([, , number]) => Number(number)));
}

export function buildWorkerScorecard(issues, pulls, releases, observedAt) {
  const rows = workers.map(name => ({ name, counts: Object.fromEntries(states.map(state => [state, 0])), cards: [] }));
  const active = issues.filter(issue => !issue.pull_request && rows.some(row => labels(issue).includes(workerLabel(row.name))));
  const linkedCards = new Map();
  const pullsByCard = new Map();
  for (const issue of active) {
    const linked = new Set(issueLinks(issue).map(link => key(link.repository, link.number)));
    pullsByCard.set(issue.number, linked);
    for (const id of linked) linkedCards.set(id, (linkedCards.get(id) || 0) + 1);
  }
  const candidates = pulls.map(pull => ({ pull, id: pullKey(pull), closes: closingIssues(pull) }));
  const deployed = new Map(releases.filter(run => run.event === "push" &&
    run.head_branch === "release/network-manager-live" && run.conclusion === "success")
    .map(run => [run.head_sha, run.html_url]));
  const now = Date.parse(observedAt);

  for (const issue of active) {
    const links = pullsByCard.get(issue.number);
    const qcPassed = boardStatus(issue, "verified") || labels(issue).includes("qc: passed");
    const recordedLive = boardStatus(issue, "live") || qcPassed;
    const linked = candidates.filter(({ id, closes, pull }) =>
      closes.has(issue.number) || (!closes.size && links.has(id) && linkedCards.get(id) === 1 &&
        (pull.state === "open" || recordedLive)))
      .map(({ pull }) => pull);
    const merged = linked.filter(pull => pull.merged_at);
    const releaseLinks = merged.map(pull => pull.base.repo.full_name.toLowerCase() === repo.toLowerCase()
      ? deployed.get(pull.merge_commit_sha) : undefined).filter(Boolean);
    const live = merged.length > 0 && merged.every(pull =>
      (pull.base.repo.full_name.toLowerCase() === repo.toLowerCase() && deployed.has(pull.merge_commit_sha)) || recordedLive);
    const building = linked.some(pull => pull.state === "open");
    const blocked = boardStatus(issue, "blocked") || (issue.issue_dependencies_summary?.blocked_by || 0) > 0;
    const waitingOnDoug = labels(issue).includes(workerLabel("Doug")) || boardStatus(issue, "waiting on doug") ||
      labels(issue).some(label => ["waiting on doug", "needs doug"].includes(label));
    const state = blocked ? "Blocked" : building ? "Building" : live ? (qcPassed ? "Verified" : "Live") :
      merged.length ? "Blocked" : "To do";
    const lastActivity = Math.max(...[issue.updated_at, issue.created_at, ...linked.map(pull => pull.updated_at)]
      .filter(Boolean).map(value => Date.parse(value)));
    const idleMinutes = Math.floor((now - lastActivity) / 60_000);
    const stuck = state !== "Verified" && (state !== "To do" || waitingOnDoug) && now - lastActivity > 3_600_000;
    const card = {
      number: issue.number, title: issue.title, state, stuck, idleMinutes, waitingOnDoug,
      deploymentPending: merged.length > 0 && !live,
      pulls: linked.map(pull => pull.html_url),
      releases: [...new Set(releaseLinks)],
    };
    for (const row of rows.filter(row => labels(issue).includes(workerLabel(row.name)))) {
      row.counts[state]++;
      row.cards.push(card);
    }
  }

  return { observedAt, rows };
}

export async function loadWorkerScorecard(token) {
  const observedAt = new Date().toISOString();
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: "Bearer " + token } : {}),
  };
  const signal = AbortSignal.timeout(8000);
  async function get(path) {
    const response = await fetch(api + path, { headers, signal, redirect: "error" });
    if (!response.ok) throw Error("GitHub returned " + response.status);
    return { body: await response.json(), next: /rel="next"/.test(response.headers.get("Link") || "") };
  }
  async function pages(path, field) {
    const results = [];
    for (let page = 1; ; page++) {
      const { body, next } = await get(path + "&per_page=100&page=" + page);
      results.push(...(field ? body[field] : body));
      if (!next) return results;
    }
  }
  const [issues, pulls, releases] = await Promise.all([
    pages(repo + "/issues?state=open"),
    pages(repo + "/pulls?state=all"),
    pages(repo + "/actions/workflows/supabase-production.yml/runs?branch=release%2Fnetwork-manager-live&event=push&status=success", "workflow_runs"),
  ]);
  const external = new Map();
  for (const issue of issues) {
    if (!issue.labels.some(label => workers.some(name => label.name.toLowerCase() === workerLabel(name)))) continue;
    for (const link of issueLinks(issue)) {
      if (link.repository.toLowerCase() !== repo.toLowerCase()) external.set(key(link.repository, link.number), link);
    }
  }
  const externalPulls = await Promise.all([...external.values()].map(async link =>
    (await get(link.repository + "/pulls/" + link.number)).body));
  return buildWorkerScorecard(issues, pulls.concat(externalPulls), releases, observedAt);
}

export function workerScorecardText(scorecard) {
  if (!scorecard.rows) return "\n\nWORKERS\nGitHub snapshot unavailable for this report.";
  const lines = scorecard.rows.map(row => row.name + " · " + states.map(state => state + " " + row.counts[state]).join(" · "));
  for (const row of scorecard.rows) {
    for (const card of row.cards) {
      if (!card.stuck && !card.waitingOnDoug && !card.deploymentPending &&
          !["Live", "Verified", "Blocked"].includes(card.state)) continue;
      const flags = [
        card.state, card.stuck && "stuck " + card.idleMinutes + " min", card.waitingOnDoug && "waiting on Doug",
        card.deploymentPending && "deployment unconfirmed",
      ].filter(Boolean);
      lines.push(row.name + " #" + card.number + " · " + flags.join(" · ") + " · " +
        [web + "/issues/" + card.number, ...card.pulls, ...card.releases].join(" "));
    }
  }
  return "\n\nWORKERS\nGitHub snapshot " + scorecard.observedAt + "\n" + lines.join("\n");
}
