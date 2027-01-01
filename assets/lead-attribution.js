(() => {
  const key = "dpa-first-touch-v1";
  const lifetime = 90 * 24 * 60 * 60 * 1000;
  const limits = {utm_source: 150, utm_medium: 150, utm_campaign: 150, utm_term: 150,
    utm_content: 150, gclid: 256, gbraid: 256, wbraid: 256, fbclid: 512, referrer: 255, landing_path: 160};

  function savedTouch() {
    try {
      const record = JSON.parse(localStorage.getItem(key));
      if (record?.expiresAt > Date.now() && record.fields) return record.fields;
    } catch { /* Attribution can still be submitted on this page. */ }
  }

  function capture() {
    const query = new URLSearchParams(location.search);
    const fields = Object.fromEntries(Object.entries(limits).map(([field, limit]) =>
      [field, (query.get(field) || "").trim().slice(0, limit)]));
    fields.landing_path = location.pathname.slice(0, limits.landing_path);
    // Strip referrer paths and query strings, which can carry private information.
    fields.referrer = "direct";
    try {
      const referrer = new URL(document.referrer);
      if (/^https?:$/.test(referrer.protocol) && referrer.origin !== location.origin) {
        fields.referrer = referrer.origin.slice(0, limits.referrer);
      }
    } catch { /* A missing referrer is a direct visit. */ }
    const saved = savedTouch();
    const campaign = touch => !!(touch?.utm_source || touch?.gclid || touch?.gbraid || touch?.wbraid);
    const external = touch => touch?.referrer && touch.referrer !== "direct";
    // The newest ad or tagged link gets the credit. A later direct visit never erases it.
    if (saved && !campaign(fields) && (campaign(saved) || external(saved) || !external(fields))) return saved;
    try {
      localStorage.setItem(key, JSON.stringify({expiresAt: Date.now() + lifetime, fields}));
    } catch { /* A blocked storage setting must not prevent lead submission. */ }
    return fields;
  }

  const fields = Object.freeze(capture());
  window.DpaLeadAttribution = fields;
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-lead-attribution]").forEach(input => {
      input.value = fields[input.name] || "";
    });
  }, {once: true});
})();

(() => {
  if (/^\/manager(?:\/|$)/i.test(location.pathname)) return;

  const visitorKey = "dpa_visitor_id";
  let visitorId = crypto.randomUUID();
  try {
    visitorId = localStorage.getItem(visitorKey) || visitorId;
    localStorage.setItem(visitorKey, visitorId);
  } catch { /* Use a tab-local identifier when browser storage is unavailable. */ }

  // Their own form or link, once they have used one. It lets the Manager show who is here.
  function form() {
    try { return localStorage.getItem("dpa_prephub_lead_id") || localStorage.getItem("dpa_form_key") || undefined; } catch { return undefined; }
  }

  let sending = false;
  async function heartbeat() {
    if (sending) return;
    sending = true;
    try {
      await fetch("https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/track-site-visit", {
        method: "POST",
        headers: {"Content-Type": "application/json", apikey: "sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk"},
        body: JSON.stringify({scope: "website", visitor_id: visitorId, path: location.pathname, form: form()}),
        signal: AbortSignal.timeout(8000),
        keepalive: true
      });
    } catch { /* Presence must not block the page. */ }
    finally { sending = false; }
  }

  heartbeat();
  setInterval(heartbeat, 15000);
  window.addEventListener("pageshow", event => { if (event.persisted) heartbeat(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) heartbeat(); });
})();
