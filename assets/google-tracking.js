// Keep Google scripts in a document without user details, form fields, or secure URLs.
(() => {
  if (navigator.userAgent.includes("DPAHelpCenterApp")) return; // our own iPhone app is not measured or advertised to
  const frame = document.createElement("iframe");
  const origin = location.origin;
  const url = new URL("/assets/google-measurement.html", origin);
  const path = location.pathname.replace(/\/index\.html$/, "/");
  url.searchParams.set("page", path);
  const query = new URLSearchParams(location.search);
  for (const key of ["gclid", "gbraid", "wbraid"]) {
    const value = key === "gclid"
      ? window.DpaLeadAttribution?.gclid || query.get(key)
      : query.get(key);
    if (/^[A-Za-z0-9_-]{16,200}$/.test(value || "")) url.searchParams.set(key, value);
  }
  if (navigator.globalPrivacyControl) url.searchParams.set("gpc", "1");
  frame.hidden = true;
  frame.title = "Site measurement";
  frame.referrerPolicy = "no-referrer";
  frame.src = url.href;

  const pending = [];
  const seen = new Set();
  let ready = false;
  let request = 0;
  const confirmations = new Map();
  function send(message) {
    if (ready) frame.contentWindow.postMessage(message, origin);
    else pending.push(message);
  }
  window.addEventListener("message", ({origin: sender, source, data}) => {
    if (sender !== origin || source !== frame.contentWindow) return;
    if (data === "dpa-measurement-ready") {
      ready = true;
      for (const message of pending.splice(0)) send(message);
    } else if (data?.type === "dpa-measurement-sent") {
      confirmations.get(data.request)?.();
    }
  });

  window.DpaGoogleTracking = {
    event(name) {
      if (!["results_view", "begin_application", "application_submitted", "prephub_login", "webinar_play", "webinar_complete"].includes(name)) return;
      if (seen.has(name)) return;
      seen.add(name);
      send({name});
    },
    lead(leadId, state, score) {
      if (!/^DPA-[A-Za-z0-9-]+$/.test(leadId)) return;
      const key = "dpa-google-conversion-v1:" + leadId;
      if (seen.has(key)) return;
      try {
        if (localStorage.getItem(key)) return;
      } catch { /* Keep in-page deduplication if storage is blocked. */ }
      seen.add(key);
      const scoreBand = [0, 25, 50].includes(score) ? "0-50" : score === 75 || score === 100 ? String(score) : undefined;
      const id = ++request;
      send({name: "generate_lead", state: ["FL", "GA"].includes(state) ? state : undefined, scoreBand, request: id});
      return new Promise(resolve => {
        const timer = setTimeout(finish, 850);
        function finish() {
          clearTimeout(timer);
          confirmations.delete(id);
          resolve();
        }
        confirmations.set(id, () => {
          try { localStorage.setItem(key, "1"); } catch { /* In-page deduplication still applies. */ }
          finish();
        });
      });
    }
  };

  if (document.body) document.body.append(frame);
  else document.addEventListener("DOMContentLoaded", () => document.body.append(frame), {once: true});
})();
