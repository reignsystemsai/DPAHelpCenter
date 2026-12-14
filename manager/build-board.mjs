import { makeSection, tiles } from "./digital-dashboard.mjs";

const repo = "reignsystemsai/DPAHelpCenter";
const github = "https://github.com/" + repo;
const api = "https://api.github.com/repos/" + repo + "/";
const workers = ["Mason", "Nova", "Iris", "Dex", "Ledger", "Gate", "Doug"];
const eastern = "America/New_York";
const clock = new Intl.DateTimeFormat("en-US", { timeZone: eastern, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const easternDate = new Intl.DateTimeFormat("en-CA", { timeZone: eastern, year: "numeric", month: "2-digit", day: "2-digit" });
const easternOffset = new Intl.DateTimeFormat("en-US", { timeZone: eastern, timeZoneName: "longOffset" });
const minute = 60_000;
const week = 7 * 24 * 60 * minute;
const statusOrder = ["Blocked", "Building", "Awaiting deploy", "To do", "Live", "Verified"];

function isoDay(date) {
  const parts = Object.fromEntries(easternDate.formatToParts(date).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join("-");
}

export function parseEta(body, timestamp) {
  const match = body?.replaceAll("*", "").match(/(?:^|\n)\s*(?:[-•]\s*)?ETA\s*:\s*(?:(\d{4}-\d{2}-\d{2})\s+)?(\d{1,2}):(\d{2})\s*(a\.?\s*m\.?|p\.?\s*m\.?)?\b/i);
  if (!match || !Number.isFinite(Date.parse(timestamp))) return null;
  const [, explicitDay, hours, minutes, meridiem] = match;
  const h = Number(hours), m = Number(minutes);
  if (m > 59 || (meridiem ? h < 1 || h > 12 : h > 23)) return null;
  const hour = meridiem ? h % 12 + (meridiem.toLowerCase().startsWith("p") ? 12 : 0) : h;
  const day = explicitDay || isoDay(new Date(timestamp));
  const local = day + "T" + String(hour).padStart(2, "0") + ":" + minutes + ":00";
  const utcGuess = Date.parse(local + "Z");
  if (!Number.isFinite(utcGuess)) return null;
  const offset = easternOffset.formatToParts(new Date(utcGuess))
    .find(part => part.type === "timeZoneName")?.value.replace("GMT", "");
  const result = Date.parse(local + (offset || "Z"));
  return Number.isFinite(result) ? result : null;
}

function trustedEta(issue, comments) {
  for (const comment of comments) {
    if (!["OWNER", "MEMBER", "COLLABORATOR"].includes(comment.author_association)) continue;
    const eta = parseEta(comment.body, comment.updated_at || comment.created_at);
    if (eta !== null) return eta;
  }
  return parseEta(issue.body, issue.created_at);
}

function closingNumbers(pull) {
  return [...(pull.body || "").matchAll(/\b(?:clos(?:e[sd]?|ing)|fix(?:e[sd])?|resolv(?:e[sd]?|ing))\s+(?:#|reignsystemsai\/DPAHelpCenter#|https:\/\/github\.com\/reignsystemsai\/DPAHelpCenter\/issues\/)(\d+)\b/gi)]
    .map(([, number]) => Number(number));
}

export function buildBoard(issues, pulls, comments, saved, releases = []) {
  const groups = workers.map(name => ({ name, cards: [] }));
  const reportCards = new Map((saved?.rows || []).flatMap(row => row.cards).map(card => [card.number, card]));
  const released = new Set(releases.filter(run => run.conclusion === "success").map(run => run.head_sha));
  const byIssue = new Map();
  const byPull = new Map();
  for (const comment of comments) {
    const number = Number(comment.issue_url?.split("/").at(-1));
    if (!number) continue;
    if (!byIssue.has(number)) byIssue.set(number, []);
    byIssue.get(number).push(comment);
  }
  for (const pull of pulls) {
    for (const number of closingNumbers(pull)) {
      if (!byPull.has(number)) byPull.set(number, []);
      byPull.get(number).push(pull);
    }
  }

  for (const issue of issues) {
    if (issue.pull_request) continue;
    const labels = (issue.labels || []).map(label => label.name.toLowerCase());
    const owners = groups.filter(group => labels.includes("worker: " + group.name.toLowerCase()));
    if (!owners.length) continue;
    const recorded = reportCards.get(issue.number);
    const issueComments = (byIssue.get(issue.number) || []).sort((a,b) =>
      Date.parse(b.updated_at || b.created_at) - Date.parse(a.updated_at || a.created_at));
    const links = byPull.get(issue.number) || [];
    const projectStatus = issue.status?.name?.toLowerCase();
    const statuses = (status) => labels.includes("status: " + status) || projectStatus === status;
    const blocked = statuses("blocked") || issue.issue_dependencies_summary?.blocked_by > 0;
    const active = links.some(pull => pull.state === "open");
    const merged = links.filter(pull => pull.merged_at);
    const verified = recorded?.state === "Verified" || statuses("verified") || labels.includes("qc: passed");
    const live = merged.length && merged.every(pull => released.has(pull.merge_commit_sha));
    const state = blocked ? "Blocked" : active ? "Building" : live ? (verified ? "Verified" : "Live") :
      recorded && ["Live", "Verified", "Blocked"].includes(recorded.state) ? recorded.state :
      merged.length ? "Awaiting deploy" : recorded?.state || "To do";
    const lastActivity = Math.max(...[issue.updated_at, issue.created_at, ...links.map(pull => pull.updated_at)]
      .filter(Boolean).map(value => Date.parse(value)), 0);
    const card = {
      number: issue.number, title: issue.title, state, eta: trustedEta(issue, issueComments),
      lastActivity, waitingOnDoug: Boolean(recorded?.waitingOnDoug || labels.includes("worker: doug") ||
        labels.includes("waiting on doug") || labels.includes("needs doug") || statuses("waiting on doug")),
    };
    for (const group of owners) group.cards.push(card);
  }
  return groups;
}

export function cardTiming(card, now) {
  const finished = ["Live", "Verified"].includes(card.state);
  const minutesLeft = card.eta === null || finished ? null : Math.ceil((card.eta - now) / minute);
  const overdue = minutesLeft !== null && now > card.eta;
  const idle = Math.max(0, Math.floor((now - card.lastActivity) / minute));
  const stalled = !finished && card.lastActivity > 0 && (card.state !== "To do" || card.waitingOnDoug)
    && now - card.lastActivity > 60 * minute;
  return { overdue, stalled, idle, minutesLeft };
}

async function list(path, signal, field) {
  const items = [];
  let page = 1;
  while (page) {
    const response = await fetch(api + path + "&page=" + page, { signal, credentials: "omit" });
    if (!response.ok) throw Error("GitHub returned " + response.status);
    const responseData = await response.json();
    items.push(...(field ? responseData[field] : responseData));
    const next = (response.headers.get("link") || "").match(/<([^>]+)>;\s*rel="next"/i)?.[1];
    const nextPage = next ? Number(new URL(next).searchParams.get("page")) : 0;
    page = nextPage > page ? nextPage : 0;
  }
  return items;
}

function savedBoard(snapshot) {
  return workers.map(name => ({
    name,
    cards: (snapshot?.rows?.find(row => row.name === name)?.cards || []).map(card => ({
      ...card, eta: null,
      lastActivity: Number.isFinite(card.idleMinutes) ? Date.parse(snapshot.observedAt) - card.idleMinutes * minute : 0,
    })),
  }));
}

function make(tag, label, className) {
  const node = document.createElement(tag);
  if (label) node.textContent = label;
  if (className) node.className = className;
  return node;
}

function start() {
  const view = document.querySelector("#view-build-board");
  if (!view) return;
  const lanes = view.querySelector("[data-board-lanes]");
  const status = view.querySelector("[data-board-status]");
  const refreshButton = view.querySelector("[data-board-refresh]");
  const workerFilter = view.querySelector("[data-board-worker]");
  const attentionFilter = view.querySelector("[data-board-attention]");
  let groups = [];
  let loadedAt = 0;
  let loading = false;

  let completedIssues;

  function show() {
    const now = Date.now();
    const all = [...new Map(groups.flatMap(group => group.cards).map(card => [card.number, card])).values()];
    tiles(view, {
      building: all.filter(card => card.state === "Building").length,
      stalled: all.filter(card => cardTiming(card, now).stalled).length,
      awaiting: all.filter(card => card.state === "Awaiting deploy").length,
      done: completedIssues ?? "—",
    });

    const stale = make("ul", "", "build-cards");
    const sections = [];
    for (const group of groups.filter(group => !workerFilter.value || group.name === workerFilter.value)) {
      const { section, body } = makeSection("board-worker-" + group.name, group.name);
      const list = make("ul", "", "build-cards");
      const cards = group.cards.map(card => ({ card, timing: cardTiming(card, now) })).filter(({ card, timing }) => {
        const flags = {
          attention: timing.overdue || timing.stalled || card.waitingOnDoug,
          overdue: timing.overdue, stalled: timing.stalled, doug: card.waitingOnDoug,
        };
        return !attentionFilter.value || flags[attentionFilter.value];
      });
      cards.sort((a,b) => Number(b.timing.overdue) - Number(a.timing.overdue)
        || Number(b.timing.stalled) - Number(a.timing.stalled)
        || statusOrder.indexOf(a.card.state) - statusOrder.indexOf(b.card.state)
        || b.card.number - a.card.number);
      for (const { card, timing } of cards) {
        const row = make("li", "", "build-card");
        const title = make("a", "#" + card.number + " " + card.title);
        title.href = github + "/issues/" + card.number;
        row.append(title);
        const labels = make("div", "", "build-card-labels");
        labels.append(make("span", card.state, "build-state"));
        if (timing.overdue) labels.append(make("span", "OVERDUE", "build-flag"));
        if (timing.stalled) labels.append(make("span", "STALLED", "build-flag"));
        if (card.waitingOnDoug) labels.append(make("span", "Waiting on Doug", "build-state"));
        row.append(labels);
        const eta = make("div", card.eta === null ? "ETA unavailable" : "ETA " + clock.format(card.eta) + " ET", "build-detail");
        if (timing.overdue) {
          eta.append(" · " + Math.ceil((now - card.eta) / minute) + " min overdue");
        } else if (timing.minutesLeft !== null) {
          eta.append(" · " + timing.minutesLeft + " min left");
        }
        row.append(eta);
        if (timing.stalled) row.append(make("div", timing.idle + " min without issue or PR activity", "build-detail"));
        const isStale = (timing.overdue && now - card.eta >= week) || (timing.stalled && now - card.lastActivity >= week);
        if (isStale) {
          labels.append(make("span", group.name, "build-state"));
          stale.append(row);
        } else list.append(row);
      }
      body.append(list.children.length ? list : make("p", "Nothing yet", "digital-empty"));
      sections.push(section);
    }
    const { section, body } = makeSection("board-stale", "Stale");
    body.append(stale.children.length ? stale : make("p", "Nothing yet", "digital-empty"));
    lanes.replaceChildren(...sections, section);
  }

  for (const name of workers) {
    const option = make("option", name);
    option.value = name;
    workerFilter.append(option);
  }
  workerFilter.addEventListener("change", show);
  attentionFilter.addEventListener("change", show);

  async function refresh() {
    if (loading || !managerSession) return;
    loading = true;
    refreshButton.disabled = true;
    status.textContent = "Loading Build Board…";
    const signal = AbortSignal.timeout(9000);
    const since = new Date(Date.now() - week).toISOString();
    const today = new Date(isoDay(new Date()) + "T00:00:00Z");
    today.setUTCDate(today.getUTCDate() - (today.getUTCDay() + 6) % 7);
    const monday = today.toISOString().slice(0, 10);
    try {
      const [issues, pulls, comments, releases, report, closed] = await Promise.allSettled([
        list("issues?state=open&per_page=100", signal),
        list("pulls?state=all&sort=updated&direction=desc&per_page=100", signal),
        list("issues/comments?since=" + encodeURIComponent(since) + "&per_page=100", signal),
        list("actions/workflows/supabase-production.yml/runs?branch=release%2Fnetwork-manager-live&event=push&status=success&per_page=100", signal, "workflow_runs"),
        supabaseClient.from("prephub_half_hour_reports").select("metrics->workers").order("slot_at",{ascending:false}).limit(1).maybeSingle(),
        list("issues?state=closed&since=" + encodeURIComponent(new Date(today.getTime() - 24 * 60 * minute).toISOString()) + "&per_page=100", signal),
      ]);
      if (closed.status === "fulfilled") completedIssues = closed.value.filter(issue =>
        !issue.pull_request && issue.state_reason !== "not_planned" && issue.closed_at &&
        isoDay(new Date(issue.closed_at)) >= monday && issue.labels?.some(label =>
          workers.some(worker => label.name.toLowerCase() === "worker: " + worker.toLowerCase()))).length;
      const snapshot = report.value?.data?.workers;
      if (issues.status === "fulfilled") {
        groups = buildBoard(issues.value, pulls.value || [], comments.value || [], snapshot, releases.value || []);
        const notes = ["GitHub " + clock.format(Date.now()) + " ET"];
        if (snapshot?.observedAt) notes.push("Release evidence " + clock.format(new Date(snapshot.observedAt)) + " ET");
        else if (releases.status === "rejected") notes.push("Release evidence unavailable");
        if (comments.status === "rejected") notes.push("Recent comment ETAs unavailable");
        if (pulls.status === "rejected") notes.push("Current pull requests unavailable");
        if (closed.status === "rejected") notes.push("Completed issues could not refresh");
        status.textContent = notes.join(" · ");
      } else if (snapshot?.rows) {
        groups = savedBoard(snapshot);
        status.textContent = "Live GitHub unavailable. Showing the " + clock.format(new Date(snapshot.observedAt)) + " ET scorecard snapshot.";
      } else {
        status.textContent = groups.length ? "Refresh failed. Showing previously loaded cards." : "GitHub cards are unavailable. Try Refresh.";
      }
      loadedAt = Date.now();
      show();
    } catch {
      status.textContent = groups.length ? "Refresh failed. Showing previously loaded cards." : "Build Board could not load. Try Refresh.";
    } finally {
      loading = false;
      refreshButton.disabled = false;
    }
  }

  refreshButton.addEventListener("click", refresh);
  document.querySelector('[data-view="build-board"]').addEventListener("click", () => {
    if (Date.now() - loadedAt > minute) void refresh();
  });
  window.addEventListener("prephub-manager-authenticated", () => {
    if (view.classList.contains("active")) void refresh();
  });
  if (managerSession && view.classList.contains("active")) void refresh();
  setInterval(() => {
    if (!managerSession || document.hidden || !view.classList.contains("active") || lanes.contains(document.activeElement)) return;
    // GitHub's unauthenticated API has a shared hourly limit. The local timing
    // labels still update every 30 seconds between remote board refreshes.
    if (Date.now() - loadedAt >= 10 * minute) void refresh();
    else if (groups.length) show();
  }, 30_000);
}

if (typeof document !== "undefined") start();
