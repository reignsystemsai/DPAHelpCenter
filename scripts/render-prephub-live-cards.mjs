import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { nextPrepHubWebinar, PREPHUB_TIME_ZONE } from "../manager/prephub-webinar-schedule.mjs";

const run = promisify(execFile);
const bucket = "prephub-instagram-cards";
// Replace only the two previously published program cards with outdated wording.
const retiredProgramCards = new Map([
  ["DPA_Card_Florida.png", "37486254dbf7d6d6c8afeae634fd974ce7688c69f0a66ae30422f921a9940182"],
  ["DPA_Card_Georgia.png", "5bea96c52e74a36e91186acf507b6d9b919080d7ea04016aa123e01bde0bc215"],
]);
const portraitUrl = "https://fklchtsxahepzfzgcqdp.supabase.co/storage/v1/object/public/prephub-live-brand/doug.jpg";
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: PREPHUB_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
const dateLabel = new Intl.DateTimeFormat("en-US", {
  timeZone: PREPHUB_TIME_ZONE, weekday: "short", month: "short", day: "numeric",
});
const states = [
  {
    state: "FL", name: "Florida", amount: "$35", program: "Florida Hometown Heroes",
    bullets: [
      "5% of your loan amount ($35K max)", "Can cover a 3.5% FHA down payment",
      "0% interest, no monthly payment", "Teachers, nurses, first responders & more",
    ],
  },
  {
    state: "GA", name: "Georgia", amount: "$12.5", program: "Georgia Dream",
    bullets: [
      "Up to 6% of the price ($12,500 max)", "Can cover a 3.5% FHA down payment",
      "0% interest, no monthly payment", "Most for protectors, educators & nurses",
    ],
  },
];
const day = 24 * 60 * 60 * 1000;
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function dateKey(timestamp) {
  const { year, month, day } = Object.fromEntries(dateFormat.formatToParts(timestamp).map(part => [part.type, part.value]));
  return `${year}-${month}-${day}`;
}

function previousEvent(now) {
  let previous = nextPrepHubWebinar(now - 35 * day);
  for (let following = nextPrepHubWebinar(previous); following <= now; following = nextPrepHubWebinar(previous)) {
    previous = following;
  }
  return previous;
}

function addCalendarDay(date, amount) {
  return new Date(Date.parse(date + "T00:00:00Z") + amount * day).toISOString().slice(0, 10);
}

export function isDayAfterLive(now) {
  return addCalendarDay(dateKey(previousEvent(now)), 1) === dateKey(now);
}

export function upcomingCards(now) {
  const cards = [];
  let previous = previousEvent(now);
  for (let month = 0; month < 12; month += 1) {
    const startsAt = nextPrepHubWebinar(previous);
    const date = dateKey(startsAt);
    const activeFrom = addCalendarDay(dateKey(previous), 1);
    for (const { state, name, amount } of states) {
      cards.push({
        state, name, amount: amount + "K", kind: "live",
        date,
        startsAt,
        activeFrom,
        filename: `DPA_Live_${state}_${date}.png`,
      });
    }
    previous = startsAt;
  }
  return cards;
}

export function programCards() {
  return states.map(state => ({ ...state, kind: "program", filename: `DPA_Card_${state.name}.png` }));
}

export function scheduleCsv(cards) {
  const rows = cards.map(card =>
    [card.state, card.date, new Date(card.startsAt).toISOString(), card.activeFrom, card.date, card.filename].join(",")
  );
  return ["state,event_date,starts_at,active_from,active_through,filename", ...rows, ""].join("\n");
}

export function cardHtml(template, portrait, card) {
  return template
    .replace(portraitUrl, () => "data:image/jpeg;base64," + portrait.toString("base64"))
    .replace("{{AMT}}", () => card.amount)
    .replace("{{STATE}}", () => card.name)
    .replace("{{DATE}}", () => dateLabel.format(card.startsAt));
}

export function programCardHtml(template, card) {
  const bullets = card.bullets.map(line => `<li>${line.replaceAll("&", "&amp;")}</li>`).join("");
  return template
    .replace("{{STATE}}", () => card.name.toUpperCase())
    .replace("{{AMT}}", () => card.amount)
    .replace("{{PROG}}", () => card.program)
    .replace("{{BULLETS}}", () => bullets);
}

export async function chromiumRenderer(binary) {
  const [liveTemplate, programTemplate, portrait] = await Promise.all([
    readFile(new URL("./prephub-live-card.html", import.meta.url), "utf8"),
    readFile(new URL("./prephub-program-card.html", import.meta.url), "utf8"),
    readFile(new URL("../webinar/prephub-live/doug.jpg", import.meta.url)),
  ]);
  return card => renderChromiumHtml(binary, card.kind === "program"
    ? programCardHtml(programTemplate, card)
    : cardHtml(liveTemplate, portrait, card));
}

export async function renderChromiumHtml(binary, markup) {
  const temporary = await mkdtemp(join(tmpdir(), "prephub-live-card-"));
  try {
    const html = join(temporary, "card.html");
    const png = join(temporary, "card.png");
    await writeFile(html, markup);
    await run(binary, [
      "--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-background-networking",
      "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--force-device-scale-factor=1",
      "--window-size=1170,2532", `--user-data-dir=${join(temporary, "chrome")}`,
      `--screenshot=${png}`, pathToFileURL(html).href,
    ], { timeout: 30_000 });
    const bytes = await readFile(png);
    if (
      bytes.length < 24 || !bytes.subarray(0, 8).equals(signature) ||
      bytes.toString("ascii", 12, 16) !== "IHDR" ||
      bytes.readUInt32BE(16) !== 1170 || bytes.readUInt32BE(20) !== 2532
    ) throw new Error("Chromium did not produce a 1170×2532 PNG");
    return bytes;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function renderWithRetry(render, card) {
  try {
    return await render(card);
  } catch {
    return await render(card);
  }
}

export async function refreshLiveCards({ now, bootstrap = false, inventory, render, publish, alert }) {
  if (!bootstrap && !isDayAfterLive(now)) return { status: "outside_refresh_day" };

  const cards = upcomingCards(now);
  const programs = programCards();
  const present = await inventory([...programs, ...cards]);
  const counts = new Map();
  for (const card of cards) {
    if (present.has(card.filename)) counts.set(card.date, (counts.get(card.date) ?? 0) + 1);
  }
  const pairs = [...counts.values()].filter(total => total === states.length).length;
  const liveRefresh = bootstrap || pairs < 3;
  const targets = (liveRefresh ? [...cards, ...programs] : programs).filter(card => !present.has(card.filename));
  if (!targets.length) {
    if (bootstrap && pairs === 12) await publish([], scheduleCsv(cards));
    return { status: "inventory_sufficient", pairs };
  }

  const rendered = [];
  const failed = [];
  for (const card of targets) {
    try {
      rendered.push({ filename: card.filename, bytes: await renderWithRetry(render, card) });
    } catch {
      failed.push(card.filename);
    }
  }
  if (failed.length) {
    await alert({
      event_key: `prephub-live-card-render:${cards[0].date}`,
      kind: "failed",
      source: "PREPHUB Live cards",
      summary: `${failed.length} PREPHUB Live card(s) failed both render attempts. First failure: ${failed[0]}.`,
      next_step: "Check the PREPHUB Live card renderer in Render. Existing cards remain available.",
      sms_status: "logged",
    });
    return { status: "render_failed", failed };
  }

  await publish(rendered, liveRefresh ? scheduleCsv(cards) : null);
  return { status: "published", uploaded: rendered.length, pairs: liveRefresh ? 12 : pairs };
}

function storageAdapter(project, { serviceKey, uploadKey }) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(project ?? "") || !(uploadKey || serviceKey)) {
    throw new Error("Set SUPABASE_URL and CARD_UPLOAD_KEY or the server-only SUPABASE_SERVICE_ROLE_KEY");
  }
  const base = project.replace(/\/$/, "");
  const storage = base + "/storage/v1";
  const headers = { apikey: serviceKey, authorization: "Bearer " + serviceKey };
  const request = (url, init) => fetch(url, {
    ...init, redirect: "error", signal: AbortSignal.timeout(12_000),
  });

  function scopedPost(filename, body, type) {
    return request(base + "/functions/v1/prephub-instagram-card-upload", {
      method: "POST",
      headers: { "x-prephub-card-key": uploadKey, "x-prephub-card-name": filename, "content-type": type },
      body,
    });
  }

  async function exists(filename) {
    const response = await request(
      `${storage}/object/public/${bucket}/${filename}?portraitCheck=${crypto.randomUUID()}`,
      { headers: { "cache-control": "no-cache" } },
    );
    if (response.status === 404) return false;
    if (response.status === 400) {
      const details = await response.json().catch(() => null);
      if (String(details?.statusCode) === "404") return false;
    }
    if (!response.ok) throw new Error(`Card inventory returned HTTP ${response.status}`);
    const reader = response.body?.getReader();
    if (!reader) return false;
    const header = Buffer.alloc(24);
    let offset = 0;
    try {
      while (offset < header.length) {
        const { done, value } = await reader.read();
        if (done) return false;
        const size = Math.min(header.length - offset, value.byteLength);
        header.set(value.subarray(0, size), offset);
        offset += size;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return header.subarray(0, 8).equals(signature)
      && header.readUInt32BE(16) === 1170 && header.readUInt32BE(20) === 2532;
  }

  async function verifyUploads(uploaded) {
    let missing = uploaded.map(({ filename }) => filename);
    for (const wait of [0, 2_000, 5_000, 10_000, 20_000]) {
      if (!missing.length) return;
      if (wait) await delay(wait);
      const results = await Promise.allSettled(missing.map(exists));
      missing = missing.filter((_, index) =>
        results[index].status !== "fulfilled" || !results[index].value);
    }
    if (missing.length) throw new Error(`Public portrait verification pending for: ${missing.join(", ")}`);
  }

  async function put(filename, bytes, type, replace = false) {
    const response = uploadKey
      ? await scopedPost(filename, bytes, type)
      : await request(`${storage}/object/${bucket}/${filename}`, {
        method: "POST",
        headers: { ...headers, "content-type": type, "x-upsert": String(replace), "cache-control": replace ? "no-cache" : "max-age=3600" },
        body: bytes,
      });
    if (!response.ok && (replace || !await exists(filename))) {
      throw new Error(`Upload of ${filename} returned HTTP ${response.status}`);
    }
  }

  async function ensureBucket() {
    const response = await request(`${storage}/bucket/${bucket}`, { headers });
    if ([400, 404].includes(response.status)) {
      const created = await request(`${storage}/bucket`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          id: bucket, name: bucket, public: true, file_size_limit: 2_000_000,
          allowed_mime_types: ["image/png", "text/csv"],
        }),
      });
      if (!created.ok) throw new Error(`Card bucket creation returned HTTP ${created.status}`);
    } else {
      if (!response.ok) throw new Error(`Card bucket check returned HTTP ${response.status}`);
      if (!(await response.json()).public) throw new Error("Card bucket must be public");
    }

  }

  return {
    async hasRetiredProgramCard(filename) {
      const response = await request(
        `${storage}/object/public/${bucket}/${filename}?portraitCheck=${crypto.randomUUID()}`,
        { headers: { "cache-control": "no-cache" } },
      );
      if (response.status === 404) return false;
      if (response.status === 400 && String((await response.json().catch(() => null))?.statusCode) === "404") return false;
      if (!response.ok) throw new Error(`Program card inventory returned HTTP ${response.status}`);
      const digest = createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex");
      return digest === retiredProgramCards.get(filename);
    },
    async hasSchedule() {
      const response = await request(`${storage}/object/public/${bucket}/live_card_schedule.csv`, { method: "HEAD" });
      if ([400, 404].includes(response.status)) return false;
      if (!response.ok) throw new Error(`Schedule inventory returned HTTP ${response.status}`);
      return true;
    },
    async inventory(cards) {
      const results = await Promise.all(cards.map(async card => await exists(card.filename) ? card.filename : null));
      return new Set(results.filter(Boolean));
    },
    async publish(rendered, schedule) {
      if (!uploadKey) await ensureBucket();

      for (const { filename, bytes } of rendered) await put(filename, bytes, "image/png", true);
      // Verify every uploaded object before making the new schedule visible.
      await verifyUploads(rendered);
      if (schedule !== null) await put("live_card_schedule.csv", schedule, "text/csv", true);
    },
    async alert(event) {
      const body = JSON.stringify(event);
      const response = uploadKey
        ? await scopedPost("render-alert", body, "application/json")
        : await request(base + "/rest/v1/doug_business_alerts?on_conflict=event_key", {
          method: "POST",
          headers: { ...headers, "content-type": "application/json", prefer: "resolution=ignore-duplicates,return=minimal" },
          body,
        });
      if (!response.ok) throw new Error(`Business Alert returned HTTP ${response.status}`);
    },
  };
}

async function main() {
  const [mode, outputPath] = process.argv.slice(2);
  const now = Date.now();
  const binary = process.env.CHROMIUM_EXECUTABLE || "chromium";
  if (mode === "--preview") {
    const card = upcomingCards(now)[0];
    const file = resolve(outputPath ?? card.filename);
    const render = await chromiumRenderer(binary);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, await render(card));
    console.log(`Rendered ${file}`);
    return;
  }
  if (mode === "--preview-programs") {
    const directory = resolve(outputPath ?? ".");
    const render = await chromiumRenderer(binary);
    await mkdir(directory, { recursive: true });
    for (const card of programCards()) await writeFile(join(directory, card.filename), await render(card));
    console.log(`Rendered both state program cards in ${directory}`);
    return;
  }
  if (!["--publish", "--bootstrap"].includes(mode)) {
    throw new Error("Use --preview [output.png], --preview-programs [directory], --publish, or --bootstrap");
  }

  const storage = storageAdapter(process.env.SUPABASE_URL, {
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    uploadKey: process.env.CARD_UPLOAD_KEY,
  });
  const programs = programCards();
  const retired = await Promise.all(programs.map(card => storage.hasRetiredProgramCard(card.filename)));
  const replacements = programs.filter((_, index) => retired[index]);
  if (replacements.length) {
    const render = await chromiumRenderer(binary);
    const rendered = await Promise.all(replacements.map(async card => ({
      filename: card.filename,
      bytes: await renderWithRetry(render, card),
    })));
    await storage.publish(rendered, null);
    console.log(JSON.stringify({ status: "program_wording_updated", uploaded: rendered.length }));
  }

  const bootstrap = mode === "--bootstrap" || !await storage.hasSchedule()
    || (await storage.inventory(programCards())).size !== programCards().length;
  if (!bootstrap && !isDayAfterLive(now)) {
    const expected = [...upcomingCards(now), ...programCards()];
    const verified = await storage.inventory(expected);
    console.log(JSON.stringify({
      status: verified.size === expected.length ? "portrait_inventory_verified" : "outside_refresh_day",
      verified: verified.size, expected: expected.length,
    }));
    return;
  }
  const result = await refreshLiveCards({
    now, bootstrap,
    ...storage,
    render: await chromiumRenderer(binary),
  });
  console.log(JSON.stringify(result));
  if (result.status === "render_failed") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
