// The lead boards (DPA, Credit, Tax, Income): each group is a card with a people count and a Leads / Workflow switch.
// DPA's transaction workflow is split into seven stops on a road; tapping a stop shows only that stop's columns.
// The boards redraw themselves after every change, so this dresses each fresh drawing. Every column and control is still the original one.
const STOPS = [
  ['Getting started', 'app started', [1, 2, 3, 4, 5, 10, 11, 12], 'appStarted', ['Yes']],
  ['Lender', 'preapproved', [6, 7, 8, 9, 30, 31, 32], 'preapprovalReceived', ['Yes']],
  ['Realtor', 'assigned', [22, 23, 13, 14, 15], 'realtorName'],
  ['Contract', 'contract in', [16, 17, 18, 19, 20, 21], 'executedContractReceived', ['Yes']],
  ['Inspection', 'passed', [24, 25, 26, 27, 28, 29], 'inspectionResults', ['Passed']],
  ['Insurance + title', 'title in', [33, 34, 35, 36, 37, 38, 39, 40], 'titleCommitmentReceived', ['Received', 'Cleared']],
  ['Closing', 'funded', [41, 42, 43, 44, 45, 46], 'fundingStatus', ['Funded', 'Closed']],
];
const LAST = 47; // Daisy's next task: on every stop
const NAMES = { lead_Id: 'Lead ID', Estimated_Dpa: 'Estimated DPA', App_started_confirm: 'App started', Credit_Score: 'Credit score' };
const nice = t => NAMES[t] || (/_/.test(t) ? t.replace(/_/g, ' ').replace(/ (\w)/g, (m, c) => ' ' + c.toLowerCase()) : t);
const el = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; e.append(...k.filter(x => x != null)); return e; };
const at = new Map(), slid = new Map();

// Counts follow the state, city and days picked at the top: hidden rows are not counted.
const put = (e, v) => { if (e && e.textContent !== String(v)) e.textContent = v; };
const tally = group => {
  put(group.querySelector('.bd-n'), group.querySelectorAll('.group-body .crm-row:not(.mbhide),:scope>.credit-grid-row:not(.mbhide)').length);
  group.querySelectorAll('.bd-road>button').forEach((b, n) => {
    const [, , , field, ok] = STOPS[n], c = [...group.querySelectorAll('.crm-row:not(.mbhide) [data-workflow-field="' + field + '"]')].filter(s => ok ? ok.includes(s.value) : s.value.trim()).length;
    put(b.querySelector('b'), c); if (b.classList.contains('z') === !!c) b.classList.toggle('z', !c);
  });
};
const dress = (board, group) => {
  const title = group.querySelector('.crm-group-title,.credit-group-title'), fold = group.querySelector('.crm-collapse,.credit-collapse'), flip = title?.querySelector('.workflow-toggle');
  if (!title || !fold || title.querySelector('.bd-n')) return;
  const i = [...board.children].indexOf(group), key = board.id + i, flow = group.classList.contains('workflow-mode'), shut = () => group.classList.contains('collapsed');
  const fresh = () => board.children[i], hit = q => fresh().querySelector(q)?.click();
  const name = fold.textContent.replace(/[⌄›]/g, '').trim();
  fold.classList.add('bd-was'); flip?.classList.add('bd-was');
  const head = el('button', 'bd-name', el('strong', '', name), el('span', 'bd-n')); head.type = 'button';
  const mark = () => head.setAttribute('aria-expanded', !shut());
  head.onclick = () => { if (fresh().classList.contains('workflow-mode') && !shut()) { hit('.workflow-toggle'); } hit('.crm-collapse,.credit-collapse'); mark(); };
  mark(); title.prepend(head);
  title.addEventListener('click', e => { if (!e.target.closest('button')) head.click(); }); // the arrow and the empty part of the row work too
  if (flip) {
    const label = flip.textContent.replace(/[⌄›]/g, '').trim(), sw = el('div', 'bd-sw');
    [['Leads', false], [label, true]].forEach(([t, on]) => { const b = el('button', on === flow ? 'on' : '', t); b.type = 'button'; b.setAttribute('aria-pressed', on === flow); b.onclick = () => { if (on !== flow) hit('.workflow-toggle'); if (shut() && on === flow) { hit('.crm-collapse,.credit-collapse'); mark(); } }; sw.append(b); });
    title.append(sw);
  }
  // People who never did anything themselves step out of sight, here and in the months. Nothing is deleted.
  if (board.id === 'kanbanBoard' && window.mbHide) { const on = window.mbHide(), b = el('button', 'bd-hide' + (on ? ' on' : ''), on ? 'Show everyone' : 'Hide not engaged'); b.type = 'button'; b.setAttribute('aria-pressed', on); b.onclick = () => window.mbHide(!on); title.querySelector('.bd-sw')?.before(b); }
  title.append(el('i', 'bd-ch'));
  group.querySelectorAll('.crm-head>div,.credit-grid-head>div').forEach(c => { if (!c.children.length) c.textContent = nice(c.textContent.trim()); });

  const box = group.querySelector('.stage-workflow'), pane = flow && box ? box : group;
  pane.addEventListener('scroll', () => slid.set(key + flow, pane.scrollLeft), { passive: true });
  if (board.id === 'kanbanBoard' && flow && box.querySelector('.workflow-grid')) {
    const road = el('div', 'bd-road');
    const pick = n => {
      at.set(key, n); road.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', j === n));
      box.querySelectorAll('.workflow-grid').forEach(r => [...r.children].forEach((c, j) => { if (j < 2) return; const o = STOPS[n][2].indexOf(j - 1); c.hidden = j - 1 !== LAST && o < 0; c.style.order = o < 0 ? 99 : o + 1; }));
    };
    STOPS.forEach(([t, done], n) => {
      const b = el('button', 'z', el('b'), el('strong', '', t), el('em', '', done)); b.type = 'button';
      b.onclick = () => { pick(n); box.scrollLeft = 0; }; road.append(b);
    });
    box.before(road); pick(at.get(key) || 0);
  }
  pane.scrollLeft = slid.get(key + flow) || 0;
};
for (const id of ['kanbanBoard', 'creditBoard', 'taxBoard', 'reviewBoard']) {
  const board = document.getElementById(id); if (!board) continue;
  board.classList.add('ldb');
  const all = () => [...board.children].forEach(g => { dress(board, g); tally(g); });
  new MutationObserver(all).observe(board, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); all();
}
