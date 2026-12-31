// Tells Google Ads that a lead came in, once per person. Nothing about the person is sent.
(() => {
  const frame = document.createElement("iframe"), url = new URL("/assets/google-measurement.html", location.origin), touch = window.DpaLeadAttribution || {};
  for (const key of ["gclid", "gbraid", "wbraid"]) if (/^[A-Za-z0-9_-]{16,200}$/.test(touch[key] || "")) url.searchParams.set(key, touch[key]);
  frame.hidden = true; frame.title = "Site measurement"; frame.referrerPolicy = "no-referrer"; frame.src = url.href;
  let ready = false, waiting = false;
  const seen = new Set(), send = () => ready ? frame.contentWindow.postMessage("ft-lead", location.origin) : (waiting = true);
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.source !== frame.contentWindow || e.data !== "ft-measurement-ready") return;
    ready = true; if (waiting) { waiting = false; send(); }
  });
  window.FtGoogleLead = (id) => {
    const key = "ft-google-lead:" + id;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { /* storage blocked: once per page still holds */ }
    if (seen.has(id)) return;
    seen.add(id); send();
  };
  document.body.append(frame);
})();
