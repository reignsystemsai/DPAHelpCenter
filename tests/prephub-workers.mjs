import assert from "node:assert/strict";
import { test } from "node:test";
import { buildWorkerScorecard, workerScorecardText } from "../supabase/functions/_shared/prephub-workers.mjs";

const repo = "reignsystemsai/DPAHelpCenter";
const web = "https://github.com/" + repo;
const now = "2026-12-05T01:00:00Z";
const issue = (number, worker, fields = {}) => ({
  number, title: "Card " + number, created_at: "2026-12-04T22:00:00Z", updated_at: "2026-12-04T23:59:00Z",
  labels: [{ name: "worker: " + worker }], ...fields,
});
const pull = (number, body, fields = {}) => ({
  number, body, state: "open", base: { repo: { full_name: repo } }, html_url: web + "/pull/" + number,
  updated_at: "2026-12-04T23:59:00Z", ...fields,
});
const merged = { state: "closed", merged_at: "2026-12-04T23:58:00Z", merge_commit_sha: "merged" };
const release = {
  event: "push", head_branch: "release/network-manager-live", head_sha: "merged",
  conclusion: "success", html_url: web + "/actions/runs/12",
};

test("worker counts require open PR, production release, and explicit QC evidence", () => {
  const cards = [
    issue(1, "Mason"),
    issue(2, "Nova"),
    issue(3, "Iris"),
    issue(4, "Dex", { status: { name: "Verified" } }),
    issue(5, "Ledger"),
    issue(6, "Gate", { body: "## Links\n- " + web + "/pull/16" }),
    issue(7, "Doug"),
    issue(8, "Gate", { pull_request: {} }),
  ];
  const pulls = [
    pull(12, "Closes #2"),
    pull(13, "Fixes #3", merged),
    pull(14, "Resolves #4", merged),
    pull(15, "Closes #5", { ...merged, merge_commit_sha: "failed" }),
    pull(16, "Historical release", merged),
  ];
  const scorecard = buildWorkerScorecard(cards, pulls, [release, {
    ...release, event: "pull_request", head_sha: "failed",
  }], now);
  assert.deepEqual(scorecard.rows.map(row => [row.name, row.cards[0].state]), [
    ["Mason", "To do"], ["Nova", "Building"], ["Iris", "Live"], ["Dex", "Verified"],
    ["Ledger", "Blocked"], ["Gate", "To do"], ["Doug", "To do"],
  ]);
  assert.equal(scorecard.rows.reduce((sum, row) => sum + Object.values(row.counts).reduce((a, b) => a + b, 0), 0), 7);
  assert.equal(scorecard.rows[3].cards[0].stuck, false);
  const email = workerScorecardText(scorecard);
  assert.match(email, /Doug #7 · To do · stuck 61 min · waiting on Doug/);
  assert.match(email, /Iris #3 · Live.*actions\/runs\/12/);
  assert.match(email, /Ledger #5 · Blocked · stuck 61 min · deployment unconfirmed/);
});

test("shared PR references do not assign unrelated cards and stale issue time uses newer PR activity", () => {
  const external = "reignsystemsai/helux-ai-inbound-calls";
  const body = "## Links\n- " + web + "/pull/10\n- https://github.com/" + external + "/pull/20\n\n**Priority** P1";
  const cards = [issue(1, "Mason", { body }), issue(2, "Nova", { body })];
  const pulls = [
    pull(10, "Common reference"),
    pull(20, "Closes " + repo + "#2", {
      base: { repo: { full_name: external } }, updated_at: "2026-12-05T00:00:00Z",
    }),
  ];
  const scorecard = buildWorkerScorecard(cards, pulls, [], now);
  assert.equal(scorecard.rows[0].counts["To do"], 1);
  assert.equal(scorecard.rows[1].counts.Building, 1);
  assert.equal(scorecard.rows[1].cards[0].stuck, false);
  assert.equal(scorecard.rows[2].cards.length, 0);
  assert.match(workerScorecardText({ rows: null }), /snapshot unavailable/);
});
