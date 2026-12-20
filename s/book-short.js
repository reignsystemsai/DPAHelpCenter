// Short booking links from welcome texts: dpahelpcenter.com/35k?CODE -> the lead's personal booking page.
(function () {
  var KEY = "sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk";
  var status = document.getElementById("status");
  var code = (location.search.replace(/^\?/, "").split("&")[0] || "").toUpperCase();
  function fail(msg) { status.textContent = msg; document.getElementById("fallback").hidden = false; }
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) { fail("Open the link from your text to book your call."); return; }
  fetch("https://fklchtsxahepzfzgcqdp.supabase.co/rest/v1/rpc/dpa_book_short_open", {
    method: "POST", cache: "no-store", credentials: "omit",
    headers: { "Content-Type": "application/json", apikey: KEY },
    body: JSON.stringify({ p_code: code })
  }).then(function (r) { return r.ok ? r.json() : Promise.reject(); })
    .then(function (path) {
      if (typeof path !== "string" || path.indexOf("/book/?t=") !== 0) return fail("This booking link is no longer available.");
      location.replace(path);
    })
    .catch(function () { fail("We couldn't open your booking. Try the link again in a moment."); });
})();
