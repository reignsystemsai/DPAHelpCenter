import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { firstName, areas } from "../supabase/functions/instagram-dm-backbone/flow.mjs";
import { renderChromiumHtml } from "./render-prephub-live-cards.mjs";

const template = new URL("./prephub-readiness-card.html", import.meta.url);

function escapeHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, symbol => entities[symbol]);
}

export function readinessMarkup(html, { name, score, areaKeys }) {
  const who = firstName(name);
  if (!who || !Number.isInteger(score) || score < 0 || score > 100
    || !Array.isArray(areaKeys) || areaKeys.some(key => !Object.hasOwn(areas, key))
    || (score === 100 ? areaKeys.length !== 0 : areaKeys.length === 0)) {
    throw new Error("Invalid readiness card record");
  }
  const items = Object.entries(areas).map(([key, { label }]) =>
    areaKeys.includes(key)
      ? `<div class="item"><span class="todo">!</span>${escapeHtml(label)}<small>WORK ON THIS</small></div>`
      : `<div class="item"><span class="ok">✓</span>${escapeHtml(label)}</div>`
  ).join("\n");
  return html.replace("{{NAME}}", () => escapeHtml(who))
    .replace("{{PCT}}", String(score))
    .replaceAll("{{DEG}}", (score * 3.6).toFixed(1))
    .replace("{{ITEMS}}", () => items);
}

export async function renderReadinessCard(record, binary = process.env.CHROMIUM_EXECUTABLE || "chromium") {
  return renderChromiumHtml(binary, readinessMarkup(await readFile(template, "utf8"), record));
}

function main() {
  const key = Buffer.from(process.env.PREPHUB_READINESS_RENDER_KEY ?? "");
  if (key.length < 32) throw Error("A scoped readiness rendering credential is required");
  let rendering = false;

  createServer(async (request, response) => {
    const reply = (status, body = "", contentType = "text/plain") => {
      response.writeHead(status, { "Content-Type": contentType, "Cache-Control": "no-store" });
      response.end(body);
    };
    if (request.method !== "POST" || request.url !== "/readiness-card") return reply(404);
    const supplied = Buffer.from(String(request.headers["x-prephub-render-key"] ?? ""));
    if (supplied.length !== key.length || !timingSafeEqual(supplied, key)) return reply(401);
    if (rendering) return reply(503);
    rendering = true;
    try {
      const chunks = [];
      let length = 0;
      for await (const part of request) {
        length += part.length;
        if (length > 2000) return reply(413);
        chunks.push(part);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      return reply(200, await renderReadinessCard(body), "image/png");
    } catch {
      return reply(422, "Readiness card unavailable");
    } finally {
      rendering = false;
    }
  }).listen(Number(process.env.PORT || 10000));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
