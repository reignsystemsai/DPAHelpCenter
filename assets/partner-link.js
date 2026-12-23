// A realtor's personal link (dpahelpcenter.com/nina) opens the homepage with ?r=nina.
// The client stays tagged to that realtor for 90 days, and the form says who will be kept updated.
(() => {
  const API = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/bdm";
  const key = "dpa-partner-v1", days = 90 * 864e5, query = new URLSearchParams(location.search);
  const from = (query.get("r") || "").toLowerCase();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(key)); if (!(saved?.until > Date.now())) saved = null; } catch { /* A blocked storage setting only means the link works on this visit. */ }
  if (query.has("r")) { query.delete("r"); history.replaceState(null, "", location.pathname + (query.size ? "?" + query : "") + location.hash); }
  const ref = /^[a-z0-9]{2,30}$/.test(from) ? from : saved?.ref;
  if (!ref) return;
  const show = first => {
    const text = `We'll keep ${first} updated on your progress.`, line = document.getElementById("partnerNotice");
    window.DpaPartner = { partner_ref: ref, partner_notice: text };
    // Not part of the saved lead: lets whoever sent them see that they started, even if they never finish.
    Object.defineProperty(window.DpaPartner, "started", { enumerable: false, value: who => { fetch(API, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...who, action: "started", slug: ref }) }).catch(() => { /* The form goes on either way. */ }); } });
    if (line) { line.textContent = text; line.hidden = false; }
  };
  if (saved?.ref === ref) show(saved.first);
  fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "link", slug: ref }), signal: AbortSignal.timeout(8000) })
    .then(r => r.ok ? r.json() : Promise.reject()).then(k => {
      if (!k.ok) { window.DpaPartner = undefined; try { localStorage.removeItem(key); } catch { /* nothing saved */ } return; }
      show(k.first); try { localStorage.setItem(key, JSON.stringify({ ref: k.slug, first: k.first, until: saved?.ref === ref ? saved.until : Date.now() + days })); } catch { /* works for this visit */ }
    }).catch(() => { /* Offline: keep what we already know. */ });
})();
