// Buyer Agreements (Tools → Buyer Agreements): every agreement a buyer signs on FT Homebuyers, filed to that client
// the moment they sign. Search a name, tap to open the exact words they signed, print or save as PDF.
// Shares its look with Referral Agreements (referral-agreements.css).
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const client = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
const day = t => t ? new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }) : '';
const stamp = t => t ? new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : '';
const digits = p => String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
const tel = p => { const d = digits(p); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : esc(p); };
const state = { rows: [], q: '', loaded: false, error: '' };

const doc = g => `<div class="ra-doc">
    <div class="ra-big">Buyer Agreement</div>
    <h2>${esc(g.client_name || g.signed_name)}</h2><div class="ra-label">Signed ${stamp(g.signed_at)}</div>
    <div class="ra-body">${esc(g.body)}</div>
    <div class="ra-grid">
      <div class="ra-party"><div class="ra-label">Buyer</div><div class="ra-sig"><span class="ra-script">${esc(g.signed_name)}</span></div>
        <div class="ra-lines"><b>${esc(g.signed_name)}</b>${[tel(g.client_phone), esc(g.client_email), esc(g.client_city)].filter(Boolean).map(l => `<div>${l}</div>`).join('')}</div></div>
      <div class="ra-party"><div class="ra-label">What the realtor is paid</div><div class="ra-lines"><b>${esc(g.pay || '')}</b></div></div>
    </div>
    <div class="ra-audit">Record ${esc(g.id)} · Document fingerprint ${esc(String(g.doc_hash || '').slice(0, 16))}…</div>
  </div>`;

function open(id) {
  const g = state.rows.find(r => r.id === id); if (!g) return;
  const ov = document.createElement('div'); ov.className = 'ra-overlay'; ov.id = 'baOverlay';
  ov.innerHTML = `<div class="ra-sheet"><div class="ra-bar"><button type="button" class="ra-btn" data-ba-print>Print or save as PDF</button><button type="button" class="ra-btn ra-close" data-ba-close>Close</button></div>${doc(g)}</div>`;
  document.body.append(ov);
  ov.addEventListener('click', e => {
    if (e.target === ov || e.target.closest('[data-ba-close]')) ov.remove();
    if (e.target.closest('[data-ba-print]')) {
      const t = document.title; document.title = `Buyer Agreement - ${g.client_name || g.signed_name} - ${day(g.signed_at)}`; // becomes the PDF's file name
      document.body.classList.add('ra-printing'); window.print(); document.body.classList.remove('ra-printing'); document.title = t;
    }
  });
}

function list() {
  const q = state.q.trim().toLowerCase(), n = q.replace(/\D/g, '');
  const rows = state.rows.filter(r => !q || [r.client_name, r.signed_name, r.client_email, r.client_city].join(' ').toLowerCase().includes(q) || (n.length > 2 && digits(r.client_phone).includes(n)));
  return state.error ? `<p class="ra-empty">${esc(state.error)}</p>` : !state.loaded ? '<p class="ra-empty">Loading agreements…</p>'
    : !rows.length ? `<p class="ra-empty">${q ? 'No agreement matches that search.' : 'No signed agreements yet. Each buyer who signs shows up here right away.'}</p>`
    : `<div class="ra-list">${rows.map(r => `<button type="button" class="ra-card" data-ba-open="${esc(r.id)}">
        <div class="ra-who"><b>${esc(r.client_name || r.signed_name)}</b><span>${[tel(r.client_phone), esc(r.client_email), esc(r.client_city)].filter(Boolean).join(' · ')}</span></div>
        <div class="ra-when">Signed ${day(r.signed_at)}</div><div class="ra-pill ok">On file</div><div class="ra-chev">›</div></button>`).join('')}</div>`;
}

function render() {
  const host = document.getElementById('buyerAgreements'); if (!host) return;
  host.innerHTML = `<div class="ra-panel">
    <div class="ra-head"><div><div class="ra-kicker">FT HOMEBUYERS</div><h2>Buyer Agreements</h2><div class="ra-sub">${state.rows.length} on file</div></div>
      <div class="ra-tools"><input class="ra-search" aria-label="Search buyer agreements" placeholder="Search name, phone or email" value="${esc(state.q)}"><button type="button" class="ra-btn" data-ba-refresh>Refresh</button></div></div>
    <div data-ba-list>${list()}</div></div>`;
  const s = host.querySelector('.ra-search'), box = host.querySelector('[data-ba-list]');
  s.oninput = () => { state.q = s.value; box.innerHTML = list(); };
  host.querySelector('[data-ba-refresh]').onclick = refresh;
  box.onclick = e => { const b = e.target.closest('[data-ba-open]'); if (b) open(b.dataset.baOpen); };
}

async function refresh() {
  const db = client(); if (!db) return;
  const { data, error } = await db.rpc('manager_buyer_agreements');
  state.loaded = true; state.error = error ? 'Could not load agreements: ' + error.message : '';
  if (data) state.rows = data;
  render();
}
document.addEventListener('click', e => { if (e.target.closest('[data-view="buyer-agreements"]')) refresh(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.getElementById('baOverlay')?.remove(); });
window.addEventListener('prephub-manager-authenticated', refresh, { once: true });
render();
