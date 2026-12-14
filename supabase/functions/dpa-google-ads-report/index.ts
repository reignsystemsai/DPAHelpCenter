import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  {auth: {persistSession: false}});
const day = 86_400_000;
const isDate = (value: unknown): value is string => typeof value === "string"
  && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value;
const whole = (value: unknown): boolean => Number.isSafeInteger(value) && Number(value) >= 0;

Deno.serve(async (req) => {
  const supplied = req.headers.get("X-DPA-Report-Key") || "";
  if (req.method !== "POST") return Response.json({error: "Use POST."}, {status: 405});
  if (!/^[a-f0-9]{64}$/.test(supplied)) {
    return Response.json({error: "Unauthorized."}, {status: 401});
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(supplied));
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const {data: allowed, error: authError} = await db.rpc("dpa_google_ads_report_authorized", {p_digest: hex});
  if (authError) return Response.json({error: "Report authorization unavailable."}, {status: 503});
  if (!allowed) return Response.json({error: "Unauthorized."}, {status: 401});

  const raw = await req.text();
  if (raw.length > 16_384) return Response.json({error: "Report too large."}, {status: 413});
  try {
    const {customerId, campaignId, campaign, currency, timeZone, days} = JSON.parse(raw);
    if (customerId !== "101-476-4962" || typeof campaignId !== "string" || !/^\d{1,20}$/.test(campaignId)
        || typeof campaign !== "string" || !campaign.trim() || campaign.length > 255
        || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)
        || typeof timeZone !== "string" || !Array.isArray(days) || ![30, 31].includes(days.length)) throw Error();
    const todayParts = new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const parts = Object.fromEntries(todayParts.map(({type, value}) => [type, value]));
    const today = Date.parse(parts.year + "-" + parts.month + "-" + parts.day);
    days.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const syncedAt = new Date().toISOString();
    const rows = days.map(({date, spend, clicks, impressions, ctr, cpc, conversions}, index) => {
      const costMicros = Math.round(spend * 1_000_000);
      if (!isDate(date) || Date.parse(date) !== today - (30 - index) * day
          || typeof spend !== "number" || spend < 0 || !whole(costMicros)
          || !whole(clicks) || !whole(impressions) || !Number.isFinite(conversions)
          || (ctr !== null && (!Number.isFinite(ctr) || ctr < 0))
          || (cpc !== null && (!Number.isFinite(cpc) || cpc < 0))) throw Error();
      return {campaign_id: campaignId, campaign_name: campaign, report_date: date, currency, time_zone: timeZone,
        cost_micros: costMicros, clicks, impressions, conversions, synced_at: syncedAt};
    });
    const {error} = await db.from("dpa_google_ads_daily").upsert(rows, {onConflict: "campaign_id,report_date"});
    if (error) {
      console.error("Google Ads report write failed.", error.code);
      return Response.json({error: "Could not save Google Ads report."}, {status: 503});
    }
    return Response.json({ok: true, days: rows.length});
  } catch {
    return Response.json({error: "Expected 30 complete account-local days, with today as an optional 31st day."}, {status: 400});
  }
});
