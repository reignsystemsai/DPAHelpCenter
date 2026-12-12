import { readFile, writeFile, copyFile } from "node:fs/promises";
import { resolve } from "node:path";

const site = resolve(process.argv[2]);
const source = (name) => new URL(name, import.meta.url);
async function replace(file, before, after) {
  const path = resolve(site, file);
  const current = await readFile(path, "utf8");
  if (current.includes(after)) return;
  if (current.split(before).length !== 2) throw Error("Lifestyle 6 source changed at " + file);
  await writeFile(path, current.replace(before, after));
}
await copyFile(source("site-panel.js"), resolve(site, "dist/whatsapp-messages.js"));
await copyFile(source("site-panel.css"), resolve(site, "dist/whatsapp-messages.css"));
await copyFile(source("site-worker.mjs"), resolve(site, "worker/whatsapp-messages.mjs"));
await replace("dist/index.html", '<script src="doug-approvals.js" defer></script>',
  '<script src="doug-approvals.js" defer></script>\n<script src="whatsapp-messages.js" defer></script>\n<link rel="stylesheet" href="whatsapp-messages.css">');
const htmlPath = resolve(site, "dist/index.html");
const priorHtml = await readFile(htmlPath, "utf8");
const panel = await readFile(source("site-panel.html"), "utf8");
const oldPanel = / {10}<details id="whatsapp-messages"[\s\S]*?<\/details>\n/;
if (oldPanel.test(priorHtml)) {
  await writeFile(htmlPath, priorHtml.replace(oldPanel, panel));
} else {
  await replace("dist/index.html", '          <details id="doug-approvals" class="business-alerts">',
    panel + '          <details id="doug-approvals" class="business-alerts">');
}
const route = '        if (path === "/api/doug-approvals") return await dougApprovalsApi(request, env, url);';
const priorRoute = '        if (path === "/api/whatsapp-messages") return await lifestyleWhatsAppApi(request, env, url);';
const newRoute = '        if (path === "/api/whatsapp-messages") return await lifestyleWhatsAppApi(request, env, url, userId);';
const priorWorker = await readFile(resolve(site, "worker/index.mjs"), "utf8");
if (priorWorker.includes(priorRoute)) await replace("worker/index.mjs", priorRoute, newRoute);
else await replace("worker/index.mjs", route, route + "\n" + newRoute);
const workerPath = resolve(site, "worker/index.mjs");
const workerSource = await readFile(workerPath, "utf8");
if (!workerSource.includes('action: "approvals_list"')) {
  const upstream = workerSource.indexOf("async function dougApprovalsApi(");
  const finish = workerSource.indexOf("\n}", upstream);
  if (upstream < 0 || finish < 0) throw Error("Missing Lifestyle 6 approvals proxy");
  const updated = workerSource.slice(upstream,finish)
    .replace("env.DOUG_APPROVAL_LIFESTYLE_KEY", "env.WA_LIFESTYLE_BRIDGE_KEY")
    .replace("lifestyle_list", "approvals_list")
    .replace("lifestyle_decide", "approvals_decide")
    .replace("/functions/v1/doug-approval-worker", "/functions/v1/make-draft")
    .replace('"x-approval-lifestyle-key": env.DOUG_APPROVAL_LIFESTYLE_KEY','"x-wa-lifestyle-key": env.WA_LIFESTYLE_BRIDGE_KEY');
  await writeFile(workerPath,workerSource.slice(0,upstream)+updated+workerSource.slice(finish));
}
const asset = '  ["/doug-approvals.js", "doug-approvals.js", "text/javascript"],';
await replace("scripts/build-daisy.mjs", asset, asset + '\n  ["/whatsapp-messages.js", "whatsapp-messages.js", "text/javascript"],\n  ["/whatsapp-messages.css", "whatsapp-messages.css", "text/css"],');
await replace("scripts/build-daisy.mjs", '"task-completion-guard.mjs", "index.mjs"', '"task-completion-guard.mjs", "whatsapp-messages.mjs", "index.mjs"');
