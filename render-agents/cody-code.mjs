import { millieCoding } from "./agents/millie/coding.mjs";
import { spawn } from "node:child_process";
import { lstat, mkdtemp, readFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCodingInGitHub } from "./agents/cody/github-runner.mjs";
import { provisionPrivateRepository } from "./agents/cody/provision-repo.mjs";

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

async function transferSource(ticketId, bundlePath) {
  const id = ticketId + "-" + randomUUID();
  const url = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/reign-coding-source?id=" + id;
  const headers = {
    authorization: "Bearer " + process.env.WORKER_LAUNCHER_GATEWAY_JWT,
    "x-worker-launcher-key": process.env.WORKER_LAUNCHER_RENDER_KEY,
  };
  const cleanup = async () => {
    try {
      const receipt = await fetch(url, { method: "DELETE", headers, redirect: "error", signal: AbortSignal.timeout(12000) });
      if (!receipt.ok) console.error(JSON.stringify({ ticket_id: ticketId, event: "source_cleanup_failed", status: receipt.status }));
    } catch (error) {
      console.error(JSON.stringify({ ticket_id: ticketId, event: "source_cleanup_failed", reason: error.name }));
    }
  };
  const stat = await lstat(bundlePath);
  if (stat.size > 8 * 1024 * 1024) throw new Error("The private checkout snapshot exceeds the 8 MiB transfer limit.");
  try {
    const upload = await fetch(url, {
      method: "POST", headers: { ...headers, "content-type": "application/octet-stream" },
      redirect: "error", body: await readFile(bundlePath), signal: AbortSignal.timeout(45000),
    });
    if (!upload.ok) throw new Error("Private checkout upload returned HTTP " + upload.status + ".");
    const { source_url: sourceUrl } = await upload.json();
    if (typeof sourceUrl !== "string" || !sourceUrl.startsWith("https://fklchtsxahepzfzgcqdp.supabase.co/storage/v1/object/sign/reign-coding-source/")) {
      throw new Error("Private checkout did not return a signed source URL.");
    }
    return { sourceUrl, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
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
  if (!response.ok) {
    const error = new Error("GitHub " + response.status + ": " + (body.message || "request failed"));
    error.status = response.status;
    throw error;
  }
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
  const request = String(claim.request ?? "");
  let repo = parseRepo(request);
  let privateSource;
  const existingTarget = Boolean(repo);
  let newRepository;
  let baseBranch = "main";
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) return { status: "blocked", summary: "I can't code yet: my GitHub access (GITHUB_TOKEN) isn't set on my worker.", artifact: "" };
  const provision = /^CODE: PROVISION PRIVATE REPO: ([a-z0-9][a-z0-9._-]{0,99})$/i.exec(request);
  if (provision) {
    if (agentId !== "reign") {
      return { status: "blocked", summary: "Only Reign can provision a private repository from a named owner order.", artifact: "" };
    }
    try {
      newRepository = await provisionPrivateRepository(provision[1], claim.ticket_id, (path, init) => github(path, token, init));
      repo = newRepository.full_name;
      baseBranch = newRepository.default_branch;
    } catch (error) {
      return { status: "blocked", summary: "Reign could not finish repository provisioning: " + error.message.slice(0, 290), artifact: "" };
    }
  }
  if (!repo) {
    const target = /\bREPO:\s*reignsystemsai\/([a-z0-9][a-z0-9._-]{0,99})(?=\s|$)/i.exec(request);
    if (target) {
      let registered;
      try {
        const details = await github("/repos/reignsystemsai/" + target[1], token);
        if (details.private === true && details.topics?.includes("reign-coding-approved")) {
          registered = details.full_name;
          baseBranch = details.default_branch ?? "main";
        }
      } catch (error) {
        if (error.status !== 404) {
          return { status: "blocked", summary: "I couldn't verify the coding allowlist: " + error.message.slice(0, 280), artifact: "" };
        }
      }
      if (registered && agentId === "reign" && /^reignsystemsai\/[a-z0-9][a-z0-9._-]{0,99}$/i.test(registered)) repo = registered;
    }
    if (!repo) return {
      status: "blocked",
      summary: "The REPO value is outside my allowed list or is missing. Use an approved repository in reignsystemsai.",
      artifact: "",
    };
  }

  const dir = await mkdtemp(join(tmpdir(), agentId + "-"));
  const branch = agentId + "/" + String(claim.ticket_id).slice(0, 8) + "-" + Date.now().toString(36);
  const auth = "AUTHORIZATION: basic " + Buffer.from("x-access-token:" + token).toString("base64");
  try {
    const clone = await run("git", ["-c", "http.extraheader=" + auth, "clone", "--depth", "50", "https://github.com/" + repo + ".git", dir], { timeoutMs: 180000 });
    if (clone.code !== 0) return { status: "blocked", summary: "I couldn't clone " + repo + " (git exit " + clone.code + "): " + clone.out.trim().slice(-230), artifact: "" };
    const checkout = await run("git", ["checkout", "-b", branch], { cwd: dir });
    if (checkout.code !== 0) throw new Error("Could not create the review branch.");
    await run("git", ["config", "user.name", name + " (AI coder)"], { cwd: dir });
    await run("git", ["config", "user.email", agentId + "@dpahelpcenter.ai"], { cwd: dir });

    const task = newRepository
      ? "Update only the initialized README.md to identify this private project repository and say that changes are reviewed through pull requests."
      : request.replace(/^\s*CODE\b[:\s-]*(?:QUICK\s+)?/i, "").replace(/\bREPO:\s*\S+/i, "").trim();
    const readOnly = /\bdry[ -]run\b/i.test(task) && /\b(?:open no pull request|do not open (?:a )?(?:pull request|PR))\b/i.test(task);
    const instructions = CODEX_RULES.replace("{{agent}}", name) + agent.instructions +
      (readOnly ? " Leave the repository unchanged. Report the test command and its result." : "");
    const base = await run("git", ["rev-parse", "HEAD"], { cwd: dir });
    if (base.code !== 0) throw new Error(name + " could not read the base commit.");
    let baseSha = base.out.trim();
    if (!existingTarget) {
      const tree = await run("git", ["rev-parse", "HEAD^{tree}"], { cwd: dir });
      if (tree.code !== 0) throw new Error("Could not read the private target tree.");
      // Transfer the current tree only. A synthetic root omits the target's Git history.
      const snapshot = await run("git", ["commit-tree", tree.out.trim(), "-m", "Temporary Reign checkout"], { cwd: dir });
      if (snapshot.code !== 0) throw new Error("Could not prepare the private target snapshot.");
      baseSha = snapshot.out.trim();
      const bundle = join(dir, ".git", "reign-source.bundle");
      const ref = "refs/heads/reign-source-snapshot";
      const marker = await run("git", ["update-ref", ref, baseSha], { cwd: dir });
      if (marker.code !== 0) throw new Error("Could not reference the private target snapshot.");
      const packed = await run("git", ["bundle", "create", bundle, ref], { cwd: dir, timeoutMs: 45000 });
      if (packed.code !== 0) throw new Error("Could not bundle the private target snapshot.");
      privateSource = await transferSource(claim.ticket_id, bundle);
    }
    const result = await runCodingInGitHub({
      agentId, token, ticketId: claim.ticket_id, repo, base: baseSha, readOnly,
      sourceUrl: privateSource?.sourceUrl, task: instructions + "\n\nTASK:\n" + task,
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
    if (push.code !== 0) return { status: "blocked", summary: "I couldn't push the review branch (git exit " + push.code + "): " + push.out.trim().slice(-245), artifact: "" };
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
        base: baseBranch,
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
      ...(newRepository ? { repository: newRepository.html_url, pull_request: pr.html_url } : {}),
      artifact: ((newRepository ? "Private repository: " + newRepository.html_url + "\nAllowlist: reign-coding-approved\n" : "") + "Pull request: " + pr.html_url + "\nBranch: " + branch + "\n" + testLine + "\n\nFiles changed:\n" + diff.out.slice(-3000) + "\n\n" + runLine).slice(0, 13500),
    };
  } catch (error) {
    return { status: "blocked", summary: "My coding run failed: " + String(error.message).slice(0, 250), artifact: "" };
  } finally {
    await privateSource?.cleanup();
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
