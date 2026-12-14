import { chmod, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const site = "https://www.dpahelpcenter.com";
const backend = "https://fklchtsxahepzfzgcqdp.supabase.co";
const testEmail = "smoke-test+prephub@dpahelpcenter.com";
const testName = "PrepHub Smoke Fixture";
const publicAssets = new Set([site, "https://cdn.jsdelivr.net", "https://fonts.googleapis.com", "https://fonts.gstatic.com"]);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function testSession(env, fetcher = fetch) {
  if (env.DPA_PREPHUB_SMOKE_ENABLED !== "1") throw Error("Set DPA_PREPHUB_SMOKE_ENABLED=1 to run the synthetic PREPHUB check.");
  const { DPA_PREPHUB_SMOKE_USER_ID: id, DPA_PREPHUB_SMOKE_PASSWORD: password, DPA_PREPHUB_PUBLISHABLE_KEY: key } = env;
  if (!uuid.test(id || "") || !password || !key?.startsWith("sb_publishable_")) {
    throw Error("Configure the synthetic PREPHUB user UUID and password, plus the project publishable key.");
  }
  const response = await fetcher(backend + "/auth/v1/token?grant_type=password", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ email: testEmail, password }),
  });
  if (!response.ok) throw Error("The dedicated PREPHUB test user did not authenticate. Check the fixture credentials.");
  const session = await response.json();
  if (session.user?.id !== id || session.user?.email?.toLowerCase() !== testEmail ||
      session.user?.role !== "authenticated" || session.user?.app_metadata?.prephub_smoke !== true ||
      !session.access_token || !session.refresh_token || !Number.isFinite(session.expires_in)) {
    throw Error("Authentication did not resolve to the marked PREPHUB fixture. Browser access was withheld.");
  }
  return { ...session, expires_at: Math.floor(Date.now()/1000) + session.expires_in };
}

export function allowSmokeRequest(raw, method, id) {
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) return false;
  const url = new URL(raw);
  if (publicAssets.has(url.origin)) {
    if (method === "OPTIONS") return false;
    if (url.origin !== site) return true;
    return ["/", "/prephub/"].includes(url.pathname) || /\.(?:css|m?js|png|jpe?g|webp|svg|ico|woff2?)$/i.test(url.pathname);
  }
  if (!id || url.origin !== backend) return false;
  if (url.pathname === "/auth/v1/user") return true;
  const scope = url.searchParams.getAll("user_id");
  return url.pathname === "/rest/v1/prephub_leads" && scope.length === 1 &&
    scope[0] === "eq." + id && url.searchParams.get("limit") === "1" &&
    /^[a-z0-9_,]+$/i.test(url.searchParams.get("select") || "id") &&
    !url.searchParams.has("or") && !url.searchParams.has("and");
}

export async function runBrowserSmoke(mode, {
  env = process.env, fetcher = fetch, launch = options => chromium.launch(options), evidenceDir,
} = {}) {
  if (!["public", "prephub"].includes(mode)) throw Error("Use public or prephub. Manager and ManyChat require separate authorized test accounts.");
  const session = mode === "prephub" ? await testSession(env, fetcher) : null;
  const browser = await launch({ executablePath: env.DPA_SMOKE_CHROMIUM_PATH || undefined, headless: true })
    .catch(() => { throw Error("Chromium unavailable. Install Chromium for Playwright or set DPA_SMOKE_CHROMIUM_PATH, then rerun."); });
  try {
    const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false, viewport: { width: 1100, height: 760 } });
    await context.route("**/*", async route => {
      const req = route.request();
      if (allowSmokeRequest(req.url(), req.method(), session?.user.id)) return route.continue();
      return route.abort();
    });
    if (session) {
      await context.addInitScript(({ origin, entry }) => {
        if (location.origin !== origin) return;
        localStorage.setItem("dpa-prephub-auth-v2", JSON.stringify(entry));
      }, { origin: site, entry: session });
    }
    const page = await context.newPage();
    const destination = mode === "public" ? site + "/" : site + "/prephub/";
    const response = await page.goto(destination, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (!response?.ok() || new URL(page.url()).origin !== site) throw Error("The allowlisted DPA page did not return successfully.");
    if (session) {
      await page.locator("#prep-account-status").filter({ hasText: /Account connected/i }).waitFor({ timeout: 15000 });
      const fixture = await page.locator("#prep-account-name").textContent();
      if (!fixture?.startsWith(testName)) throw Error("The authorized browser did not display the dedicated synthetic profile.");
    } else {
      await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 10000 });
      if (!/dpa help center|down payment assistance/i.test(await page.title())) throw Error("The DPA home page title did not match.");
    }
    const proof = {
      mode, passed: true, url: destination, status: response.status(), checkedAt: new Date().toISOString(),
      screenshotKind: session ? "synthetic verification card" : "public viewport",
    };
    const parent = evidenceDir || tmpdir();
    await mkdir(parent, { recursive: true, mode: 0o700 });
    const directory = await mkdtemp(join(parent, "dpa-smoke-"));
    const screenshot = join(directory, mode + ".png");
    if (session) {
      const protectedProof = await browser.newContext({ viewport: { width: 920, height: 360 } });
      const proofPage = await protectedProof.newPage();
      await proofPage.setContent("<main style='padding:50px;font:24px system-ui;color:#081f5c'><h1>PREPHUB synthetic account verified</h1><p>Dedicated fixture signed in and displayed its saved profile.</p><p id='stamp'></p></main>");
      await proofPage.locator("#stamp").evaluate((node, time) => { node.textContent = time; }, proof.checkedAt);
      await proofPage.screenshot({ path: screenshot });
      await protectedProof.close();
    } else {
      await page.screenshot({ path: screenshot, animations: "disabled", timeout: 15000 });
    }
    await chmod(screenshot, 0o600);
    return { ...proof, screenshot };
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const proof = await runBrowserSmoke(process.argv[2], { evidenceDir: process.env.DPA_SMOKE_EVIDENCE_DIR });
    console.log(JSON.stringify(proof));
  } catch (error) {
    const safe = /^(?:Use public|Set DPA_|Configure the|The dedicated|Authentication did not|Chromium unavailable|The allowlisted|The authorized browser|The DPA home)/;
    console.error(safe.test(error.message) ? error.message :
      "Browser proof could not be verified. Check the test fixture, Render network access, and browser installation.");
    process.exitCode = 1;
  }
}
