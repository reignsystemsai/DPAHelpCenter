// Signed-in leads: "Book" buttons open their personal booking page directly (no "send me my link" step).
(function () {
  var API = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/leadleve-booking';
  function token() {
    try { var s = JSON.parse(localStorage.getItem('dpa-prephub-auth-v2') || 'null'); return (s && (s.access_token || (s.currentSession && s.currentSession.access_token))) || ''; } catch (e) { return ''; }
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="/book/"]');
    if (!a || /[?&]t=/.test(a.getAttribute('href'))) return;
    var t = token(); if (!t) return;
    e.preventDefault();
    var label = a.textContent; a.textContent = 'Opening your booking…';
    var lead = new URLSearchParams(location.search).get('lead') || localStorage.getItem('dpa_prephub_lead_id') || '';
    fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
      body: JSON.stringify({ action: 'my_link', lead: lead }) })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
      .then(function (j) { location.href = j.url; })
      .catch(function () { a.textContent = label; location.href = a.getAttribute('href'); });
  });
})();
