import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const runFile = promisify(execFile);
const runnerRepo = "/repos/reignsystemsai/lifestylesix";
const maxPatchBytes = 4 * 1024 * 1024;
const waitLimitMs = 28 * 60 * 1000;

async function github(path, token, body, redirect = "error") {
  const response = await fetch("https://api.github.com" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: "Bearer " + token,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "x-github-api-version": "2026-03-10",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect,
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok && !(redirect === "manual" && response.status === 302)) {
    const error = new Error("GitHub Actions returned HTTP " + response.status + " for " + path);
    error.status = response.status;
    throw error;
  }
  return response;
}

async function downloadArtifact(artifact, token, files) {
  if (artifact.expired || artifact.size_in_bytes > maxPatchBytes) {
    throw new Error("The GitHub Actions coding artifact is expired or too large.");
  }
  const redirect = await github(runnerRepo + "/actions/artifacts/" + artifact.id + "/zip", token, undefined, "manual");
  const url = new URL(redirect.headers.get("location") ?? "");
  if (url.protocol !== "https:") throw new Error("GitHub returned an invalid artifact download URL.");
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000) });
  if (!response.ok || !response.body) throw new Error("GitHub Actions coding artifact download failed.");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > maxPatchBytes) throw new Error("The GitHub Actions coding archive is too large.");
    chunks.push(chunk);
  }

  const directory = await mkdtemp(join(tmpdir(), "cody-artifact-"));
  try {
    const archive = join(directory, "cody.zip");
    const zip = Buffer.concat(chunks);
    if (artifact.digest?.startsWith("sha256:") &&
        "sha256:" + createHash("sha256").update(zip).digest("hex") !== artifact.digest) {
      throw new Error("GitHub Actions artifact checksum mismatch for " + artifact.name + ".");
    }
    await writeFile(archive, zip);
    const options = {
      env: { PATH: process.env.PATH },
      maxBuffer: maxPatchBytes,
      timeout: 10000,
    };
    const listing = await runFile("unzip", ["-Z1", archive], options);
    const entries = listing.stdout.trim().split("\n").sort();
    if (entries.length !== files.length || [...files].sort().some((file, i) => file !== entries[i])) {
      throw new Error("GitHub Actions returned unexpected artifact files.");
    }
    const extracted = join(directory, "extracted");
    await runFile("unzip", ["-qq", "-n", archive, "-d", extracted], options);
    return Promise.all(files.map(async file => {
      const path = join(extracted, file);
      const entry = await lstat(path);
      if (!entry.isFile() || entry.size === 0 || entry.size > maxPatchBytes) {
        throw new Error("Invalid artifact file: " + file);
      }
      return readFile(path, "utf8");
    }));
  } catch (error) {
    const detail = error.stderr?.trim() || (error.code ? "extractor exit " + error.code : error.message);
    throw new Error("Could not read GitHub Actions artifact " + artifact.name + ": " + detail.replaceAll(directory, "[temp]").slice(0, 250));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function parseTestReport(report) {
  const result = JSON.parse(report);
  if (typeof result?.command !== "string" || !result.command.trim() ||
      !Number.isInteger(result.exitCode) || result.exitCode < 0 || result.exitCode > 255 ||
      typeof result.output !== "string" || !/^[0-9a-f]{40}$/.test(result.tree ?? "")) {
    throw new Error("GitHub Actions returned invalid test evidence.");
  }
  return result;
}

export async function runCodingInGitHub({ agentId, token, ticketId, repo, base, task, readOnly = false, sourceUrl }) {
  const metadata = await github(runnerRepo, token).then(response => response.json());
  if (metadata.private !== true || metadata.visibility !== "private") {
    throw new Error("Cody's GitHub runner repository must stay private.");
  }
  const dispatch = await github(runnerRepo + "/actions/workflows/cody-coding.yml/dispatches", token, {
    ref: "main",
    inputs: { ticket: ticketId, target: repo, base, task, ...(readOnly ? { read_only: true } : {}), ...(sourceUrl ? { source_url: sourceUrl } : {}) },
  }).then(response => response.json());
  if (!Number.isSafeInteger(dispatch.workflow_run_id)) throw new Error("GitHub did not return a Cody run ID.");
  const runId = dispatch.workflow_run_id;
  const runUrl = "https://github.com/reignsystemsai/lifestylesix/actions/runs/" + runId;
  console.log(JSON.stringify({ agent_id: agentId, ticket_id: ticketId, github_run: runUrl, status: "dispatched" }));

  const runPath = runnerRepo + "/actions/runs/" + runId;
  const deadline = Date.now() + waitLimitMs;
  let runWasVisible = false;
  let loggedVisibilityWait = false;
  while (Date.now() < deadline) {
    let run;
    try {
      run = await github(runPath, token).then(response => response.json());
      runWasVisible = true;
    } catch (error) {
      // A successful dispatch can return its ID before the run is visible.
      if (runWasVisible || error.status !== 404) throw error;
      if (!loggedVisibilityWait) {
        loggedVisibilityWait = true;
        console.log(JSON.stringify({ ticket_id: ticketId, github_run: runUrl, status: "waiting_for_github_run" }));
      }
      await sleep(2000);
      continue;
    }
    if (run.status === "completed") {
      console.log(JSON.stringify({ agent_id: agentId, ticket_id: ticketId, github_run: runUrl, conclusion: run.conclusion }));
      if (run.conclusion !== "success") throw new Error("GitHub Actions ended with " + run.conclusion + ". " + runUrl);
      if (readOnly) return { runUrl };
      const result = await github(runPath + "/artifacts", token).then(response => response.json());
      const artifact = result.artifacts?.find(candidate => candidate.name === "cody-patch");
      const evidence = result.artifacts?.find(candidate => candidate.name === "cody-tests");
      if (!artifact || !evidence) throw new Error("GitHub Actions did not return both patch and test evidence. " + runUrl);
      const [[patch], [before, after]] = await Promise.all([
        downloadArtifact(artifact, token, ["cody.patch"]),
        downloadArtifact(evidence, token, ["cody-before.json", "cody-after.json"]),
      ]);
      return { patch, before: parseTestReport(before), after: parseTestReport(after), runUrl };
    }
    await sleep(8000);
  }
  await github(runPath + "/cancel", token, {}).catch(() => {});
  throw new Error("The GitHub Actions run exceeded the Cody time limit. " + runUrl);
}
