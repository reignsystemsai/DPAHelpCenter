// Referral Agreements vault (Tools → Referral Agreements): every La Rosa Realty Referral Agreement signed in
// RealtorLeve lands here the moment it's saved. Tap one to open the full signed document (print / save as PDF).
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const client = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
const day = t => t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
const stamp = t => t ? new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : '';
const tel = p => { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : esc(p); };
const sig = (typed, img) => img ? `<img src="${esc(img)}" alt="Signature" class="ra-sigimg">` : typed ? `<span class="ra-script">${esc(typed)}</span>` : '';
const state = { rows: [], versions: {}, q: '', loaded: false, error: '' };

const party = (label, sigHtml, lines) => `<div class="ra-party"><div class="ra-label">${label}</div><div class="ra-sig">${sigHtml || ''}</div>
  <div class="ra-lines">${lines.filter(Boolean).map((l, i) => i ? `<div>${l}</div>` : `<b>${l}</b>`).join('')}</div></div>`;

function doc(g) {
  const v = state.versions[g.version] || {};
  return `<div class="ra-doc">
    <div class="ra-big"><span>25%</span> Referral Agreement</div>
    <h2>${esc(v.title || 'La Rosa Realty Referral Agreement')}</h2><div class="ra-label">Version ${esc(g.version)}</div>
    <div class="ra-body">${esc(v.body || '')}</div>
    <div class="ra-grid">
      ${party('Referring Agent', sig(v.referrer_name), [`${esc(v.referrer_name || 'Douglas R. Thompson')}, Realtor`, 'License SL3297954 (FL)', '689-282-8783', v.referrer_signed_at && `Signed ${day(v.referrer_signed_at)}`])}
      ${party('Receiving Agent', sig(g.signature, g.signature_image), [esc(g.agent_name), `License ${esc(g.license_number)} (${esc(g.license_state)})`, tel(g.agent_phone), esc(g.agent_email), `Signed ${stamp(g.signed_at)}`])}
      ${party('Referring Broker', v.rb_signed_at ? sig(v.rb_signature, v.rb_signature_image) : '', ['La Rosa Realty Orlando, LLC', 'License BK3272476', '2400 W Sand Lake Rd, Suite 777, Orlando, FL 32809', '689-339-3803', v.rb_signed_at ? `${esc(v.rb_signer_name)} · Signed ${day(v.rb_signed_at)}` : '<span class="ra-wait">Waiting for La Rosa broker signature</span>'])}
      ${party('Receiving Broker', g.broker_signed_at ? sig(g.broker_signature, g.broker_signature_image) : '', [esc(g.broker_name), `License ${esc(g.broker_license)}`, esc(g.broker_address), tel(g.broker_phone), esc(g.broker_email),
        g.broker_signed_at ? `${esc(g.broker_signer_name)} · Signed ${stamp(g.broker_signed_at)}` : '<span class="ra-wait">Waiting for broker signature</span>'])}
    </div>
    <div class="ra-audit">Record ${esc(g.id)} · Signed from IP ${esc(g.signed_ip || '—')} · Document fingerprint ${esc(String(g.doc_hash || '').slice(0, 16))}…</div>
  </div>`;
}

function open(id) {
  const g = state.rows.find(r => r.id === id); if (!g) return;
  const ov = document.createElement('div'); ov.className = 'ra-overlay'; ov.id = 'raOverlay';
  ov.innerHTML = `<div class="ra-sheet"><div class="ra-bar"><button type="button" class="ra-btn" data-ra-print>Print or save as PDF</button><button type="button" class="ra-btn ra-close" data-ra-close>Close</button></div>${doc(g)}</div>`;
  document.body.append(ov);
  ov.addEventListener('click', e => {
    if (e.target === ov || e.target.closest('[data-ra-close]')) ov.remove();
    if (e.target.closest('[data-ra-print]')) { document.body.classList.add('ra-printing'); window.print(); document.body.classList.remove('ra-printing'); }
  });
}

function render() {
  const host = document.getElementById('referralAgreements'); if (!host) return;
  const q = state.q.toLowerCase();
  const rows = state.rows.filter(r => !q || [r.agent_name, r.broker_name, r.agent_email, r.license_number].join(' ').toLowerCase().includes(q));
  const done = state.rows.filter(r => r.broker_signed_at).length;
  host.innerHTML = `<div class="ra-panel">
    <div class="ra-head"><div><div class="ra-kicker">LA ROSA REALTY · 25% REFERRAL</div><h2>Referral Agreements</h2>
      <div class="ra-sub">${state.rows.length} signed · ${done} countersigned by broker · ${state.rows.length - done} waiting</div></div>
      <div class="ra-tools"><input class="ra-search" placeholder="Search realtor or brokerage" value="${esc(state.q)}"><button type="button" class="ra-btn" data-ra-refresh>Refresh</button></div></div>
    ${state.error ? `<p class="ra-empty">${esc(state.error)}</p>` : !state.loaded ? '<p class="ra-empty">Loading agreements…</p>' : !rows.length ? '<p class="ra-empty">No signed agreements yet. Each realtor who signs in RealtorLeve shows up here right away.</p>' :
      `<div class="ra-list">${rows.map(r => `<button type="button" class="ra-card" data-ra-open="${esc(r.id)}">
        <div class="ra-who"><b>${esc(r.agent_name)}</b><span>${esc(r.broker_name)} · License ${esc(r.license_number)} (${esc(r.license_state)})</span></div>
        <div class="ra-when">Signed ${day(r.signed_at)}</div>
        <div class="ra-pill ${r.broker_signed_at ? 'ok' : 'wait'}">${r.broker_signed_at ? 'Countersigned' : 'Waiting for broker'}</div>
        <div class="ra-chev">›</div></button>`).join('')}</div>`}
  </div>`;
  const s = host.querySelector('.ra-search');
  s.oninput = () => { state.q = s.value; const pos = s.selectionStart; render(); const n = document.querySelector('#referralAgreements .ra-search'); n.focus(); n.setSelectionRange(pos, pos); };
  host.querySelector('[data-ra-refresh]').onclick = refresh;
  host.querySelectorAll('[data-ra-open]').forEach(b => b.onclick = () => open(b.dataset.raOpen));
}

async function refresh() {
  const db = client(); if (!db) return;
  const { data, error } = await db.rpc('manager_referral_agreements');
  state.loaded = true; state.error = error ? 'Could not load agreements: ' + error.message : '';
  if (data) { state.rows = data.agreements || []; state.versions = Object.fromEntries((data.versions || []).map(v => [v.version, v])); }
  render();
}
document.addEventListener('click', e => { if (e.target.closest('[data-view="referral-agreements"]')) refresh(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.getElementById('raOverlay')?.remove(); });
window.addEventListener('prephub-manager-authenticated', refresh, { once: true });
render();
