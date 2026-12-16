import { millieCoding } from "./agents/millie/coding.mjs";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCodingInGitHub } from "./agents/cody/github-runner.mjs";

const ALLOWED_REPOS = new Set([
  "reignsystemsai/helux-ai-workforce",
  "reignsystemsai/DPAHelpCenter",
  "reignsystemsai/lifestylesix",
]);
const DEFAULT_REPO = "reignsystemsai/helux-ai-workforce";

export function isCodeJob(request) {
  return /^\s*CODE\b/i.test(String(request || ""));
}

function run(cmd, args, { cwd, env = {}, timeoutMs = 600000, input } = {}) {
  return new Promise((resolve) => {
    // Child processes get only what they need: never the worker's own secrets.
    const child = spawn(cmd, args, {
      cwd,
      env: { PATH: process.env.PATH, HOME: process.env.HOME || "/tmp", LANG: "C.UTF-8", CI: "1", ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    const keep = (chunk) => { out = (out + chunk.toString()).slice(-60000); };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out }); });
    child.on("error", (error) => { clearTimeout(timer); resolve({ code: -1, out: String(error.message) }); });
    if (input) child.stdin.end(input); else child.stdin.end();
  });
}

function formatTests(heading, result) {
  const outcome = result.exitCode === 0 ? "PASSED" : "FAILED";
  const output = (result.output || "(No command output.)").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");
  const log = ["$ " + result.command, output].join("\n").split("\n").map(line => "    " + line).join("\n");
  return "### " + heading + " — " + outcome + " (exit " + result.exitCode + ")\n\n" + log;
}

export function parseRepo(request) {
  const header = /\bREPO:\s*(\S*)/i.exec(request);
  if (!header) return DEFAULT_REPO;

  const selector = header[1].replace(/[),;.!?]+$/, "").toLowerCase();
  return [...ALLOWED_REPOS].find(repo => {
    const canonical = repo.toLowerCase();
    return selector === (selector.includes("/") ? canonical : canonical.split("/")[1]);
  }) ?? null;
}

async function github(path, token, init = {}) {
  const response = await fetch("https://api.github.com" + path, {
    ...init,
    headers: {
      authorization: "Bearer " + token,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "user-agent": "reign-coding-runner",
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("GitHub " + response.status + ": " + (body.message || "request failed"));
  return body;
}

const CODEX_RULES = [
  "You are {{agent}}, Doug's coding agent. Make the change the task asks for, completely, in this repository.",
  "Rules: keep each feature in its own module/folder (never mix Daisy's business-call code with PrepHub lead-call code);",
  "change only what the task needs; keep existing tests passing; add or update tests for what you change;",
  "run the test suite before you finish; do not touch secrets, .env files, CI config or deployment settings;",
  "ChatGPT and every agent need Doug's explicit YES for the specific action before suspending, deleting, scaling down, or changing the plan of Reign's Render worker srv-dcf2jat6e07s73bbh7i0.",
  "do not commit, push or open pull requests yourself (the worker does that). End with a short plain-English summary of what you changed and why.",
].join(" ");

export async function runCodeJob(apiKey, claim, agentId = "reign") {
  const agent = agentId === millieCoding.id ? millieCoding : { id: "reign", name: "Reign", instructions: " Keep quick fixes local to the requested part of the app. If the task requires broader work, report it for Millie." };
  if (agent.id !== agentId) throw new Error("Unknown coding agent");
  const { name } = agent;
  const repo = parseRepo(String(claim.request ?? ""));
  if (!repo) {
    return {
      status: "blocked",
      summary: "The REPO value is missing or outside my allowed list. Use DPAHelpCenter, helux-ai-workforce, or lifestylesix, with or without the reignsystemsai/ prefix.",
      artifact: "",
    };
  }
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) return { status: "blocked", summary: "I can't code yet: my GitHub access (GITHUB_TOKEN) isn't set on my worker.", artifact: "" };

  const dir = await mkdtemp(join(tmpdir(), agentId + "-"));
  const branch = agentId + "/" + String(claim.ticket_id).slice(0, 8) + "-" + Date.now().toString(36);
  const auth = "AUTHORIZATION: basic " + Buffer.from("x-access-token:" + token).toString("base64");
  try {
    const clone = await run("git", ["-c", "http.extraheader=" + auth, "clone", "--depth", "50", "https://github.com/" + repo + ".git", dir], { timeoutMs: 180000 });
    if (clone.code !== 0) return { status: "blocked", summary: "I couldn't clone " + repo + ".", artifact: clone.out.slice(-2000) };
    const checkout = await run("git", ["checkout", "-b", branch], { cwd: dir });
    if (checkout.code !== 0) throw new Error("Could not create the review branch.");
    await run("git", ["config", "user.name", name + " (AI coder)"], { cwd: dir });
    await run("git", ["config", "user.email", agentId + "@dpahelpcenter.ai"], { cwd: dir });

    const task = String(claim.request).replace(/^\s*CODE\b[:\s-]*(?:QUICK\s+)?/i, "").replace(/\bREPO:\s*\S+/i, "").trim();
    const readOnly = /\bdry[ -]run\b/i.test(task) && /\b(?:open no pull request|do not open (?:a )?(?:pull request|PR))\b/i.test(task);
    const instructions = CODEX_RULES.replace("{{agent}}", name) + agent.instructions +
      (readOnly ? " Leave the repository unchanged. Report the test command and its result." : "");
    const base = await run("git", ["rev-parse", "HEAD"], { cwd: dir });
    if (base.code !== 0) throw new Error(name + " could not read the base commit.");
    const result = await runCodingInGitHub({
      agentId, token, ticketId: claim.ticket_id, repo, base: base.out.trim(), readOnly, task: instructions + "\n\nTASK:\n" + task,
    });
    if (readOnly) {
      return {
        status: "completed",
        summary: "Dry run finished with no file changes. See the Codex step for the test results: " + result.runUrl,
        artifact: "GitHub Actions run: " + result.runUrl,
      };
    }
    const applied = await run("git", ["apply", "--index", "--whitespace=nowarn", "-"], { cwd: dir, input: result.patch });
    if (applied.code !== 0) throw new Error(name + " could not apply the runner's patch. " + result.runUrl);
    const runLine = "GitHub Actions run: " + result.runUrl;
    const beforeTree = await run("git", ["rev-parse", "HEAD^{tree}"], { cwd: dir });
    const afterTree = await run("git", ["write-tree"], { cwd: dir });
    if (beforeTree.code !== 0 || beforeTree.out.trim() !== result.before.tree ||
        afterTree.code !== 0 || afterTree.out.trim() !== result.after.tree ||
        result.before.command !== result.after.command) {
      throw new Error("Test evidence does not match the review patch. " + runLine);
    }
    const status = await run("git", ["status", "--porcelain"], { cwd: dir });
    if (!status.out.trim()) {
      return { status: "blocked", summary: "Codex finished without changing any files, so I opened no pull request.", artifact: runLine };
    }
    const protectedChanges = await run("git", [
      "diff", "--cached", "--quiet", "--", ".github/workflows", ":(glob)**/.env", ":(glob)**/.env.*",
    ], { cwd: dir });
    if (protectedChanges.code !== 0) {
      throw new Error(name + " could not verify that the staged patch leaves protected paths untouched. " + runLine);
    }
    const commit = await run("git", ["commit", "-qm", name + ": " + task.slice(0, 72)], { cwd: dir });
    if (commit.code !== 0) throw new Error("Git could not commit the coding changes.");
    const push = await run("git", ["-c", "http.extraheader=" + auth, "push", "-u", "origin", branch], { cwd: dir, timeoutMs: 180000 });
    if (push.code !== 0) return { status: "blocked", summary: "I made the change but couldn't push the branch to GitHub.", artifact: push.out.slice(-2000) };
    const diff = await run("git", ["show", "--stat", "--oneline", "HEAD"], { cwd: dir });
    const failing = result.after.exitCode !== 0;
    const testLine = "Tests before: " + (result.before.exitCode === 0 ? "PASSED" : "FAILED") +
      " · after: " + (failing ? "FAILED" : "PASSED");
    const testEvidence = formatTests("Before the change", result.before) + "\n\n" + formatTests("After the change", result.after);
    const pr = await github("/repos/" + repo + "/pulls", token, {
      method: "POST",
      body: JSON.stringify({
        title: (failing ? "FAILING — " : "") + name + ": " + task.slice(0, 80),
        draft: failing,
        head: branch,
        base: "main",
        body: "Opened by " + name + " (AI coder) for Helix job " + claim.ticket_id + ".\n\n**Task**\n" + task.slice(0, 3000) +
          "\n\n**" + testLine + (failing ? " — FAILING draft, do not merge" : "") + "**\n\n" +
          testEvidence + "\n\n" + runLine + "\n\n**Files**\n```\n" + diff.out.slice(-3000) +
          "\n```\n\nDoug approves before anything goes live.",
      }),
    });
    const summary = (failing ? "Tests still failed after the repair attempt. I opened FAILING draft PR #" + pr.number + ": " : "Tests passed. I opened PR #" + pr.number + " for Doug's approval: ") + pr.html_url;
    return {
      status: "completed",
      summary: summary.slice(0, 370),
      artifact: ("Pull request: " + pr.html_url + "\nBranch: " + branch + "\n" + testLine + "\n\nFiles changed:\n" + diff.out.slice(-3000) + "\n\n" + runLine).slice(0, 13500),
    };
  } catch (error) {
    return { status: "blocked", summary: "My coding run failed: " + String(error.message).slice(0, 250), artifact: "" };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
