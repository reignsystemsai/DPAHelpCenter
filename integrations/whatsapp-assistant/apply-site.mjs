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
await replace("dist/index.html", '          <details id="doug-approvals" class="business-alerts">',
  (await readFile(source("site-panel.html"), "utf8")) + '          <details id="doug-approvals" class="business-alerts">');
const route = '        if (path === "/api/doug-approvals") return await dougApprovalsApi(request, env, url);';
await replace("worker/index.mjs", route, route + '\n        if (path === "/api/whatsapp-messages") return await lifestyleWhatsAppApi(request, env, url);');
const asset = '  ["/doug-approvals.js", "doug-approvals.js", "text/javascript"],';
await replace("scripts/build-daisy.mjs", asset, asset + '\n  ["/whatsapp-messages.js", "whatsapp-messages.js", "text/javascript"],\n  ["/whatsapp-messages.css", "whatsapp-messages.css", "text/css"],');
await replace("scripts/build-daisy.mjs", '"task-completion-guard.mjs", "index.mjs"', '"task-completion-guard.mjs", "whatsapp-messages.mjs", "index.mjs"');
