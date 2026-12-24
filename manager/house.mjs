// The house look, the parts CSS can't do: one page title on every tool page, and long panels folded into drop-downs.
const TITLES = { marketing: ['MARKETING'], webinar: ['WEBINAR ', 'CENTER'], 'self-audit': ['SELF', 'AUDIT'], autopilot: ['AUTO', 'PILOT'], worklists: ['WORK', 'LISTS'], 'lead-desk': ['LEAD', 'DESK'], scripts: ['SCRIPTS'], 'build-board': ['BUILD', 'BOARD'], engagement: ['ENGAGEMENT ', 'RESULTS'] };
const day = () => new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
for (const [id, [a, b]] of Object.entries(TITLES)) {
  const view = document.getElementById('view-' + id);
  if (!view || view.querySelector(':scope>.hs-top')) continue;
  const top = document.createElement('div'), h = document.createElement('h2'), d = document.createElement('em');
  top.className = 'hs-top'; h.append(a); d.textContent = day();
  if (b) { const s = document.createElement('span'); s.textContent = b; h.append(s); }
  top.append(h, d); view.prepend(top);
}
// Each panel here keeps everything it had; its heading row opens and shuts it.
const fold = el => {
  if (!el || el.classList.contains('hs-fold')) return;
  let row = el.querySelector(':scope>.panel-head');
  if (!row) { const h = el.querySelector(':scope>h3'); if (!h) return; row = document.createElement('div'); h.before(row); row.append(h); }
  el.classList.add('hs-fold'); row.classList.add('hs-row'); row.tabIndex = 0; row.setAttribute('role', 'button');
  const set = on => { el.classList.toggle('on', on); row.setAttribute('aria-expanded', on); };
  const flip = e => { if (!e.target.closest('button,a,input,select,label')) set(!el.classList.contains('on')); };
  row.addEventListener('click', flip);
  row.addEventListener('keydown', e => { if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(e); } });
  set(false);
};
['#prephub-live-marketing', '.engagement-ladder-counts', '#daisy-guidance-patches', '[data-business-alerts]'].forEach(q => { const el = document.querySelector(q); if (el) { el.classList.add('panel'); fold(el); } });
