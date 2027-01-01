// Launch Plan (under Today): the day by day plan to open for business. The plan and the answers live in manager_plans, owner only.
const ID = 'launch-2027-01-06', host = document.getElementById('launchPlan');
const db = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
const H = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
// "**bold**" and "- item" are the only marks the plan uses.
const inline = (el, text) => { text.split('**').forEach((t, i) => t && el.append(i % 2 ? H('b', '', t) : t)); return el; };
const rich = text => {
  const out = []; let ul = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('- ')) { if (!ul) out.push(ul = H('ul')); ul.append(inline(H('li'), line.slice(2))); }
    else { ul = null; out.push(inline(H('p'), line)); }
  }
  return out;
};
let answers = {}, queue = Promise.resolve();
async function save(id, value, note) {
  note.textContent = 'Saving…';
  const now = await db().from('manager_plans').select('answers').eq('id', ID).single();
  const next = { ...(now.data?.answers || answers), [id]: value };
  const { data, error } = now.error ? now : await db().from('manager_plans').update({ answers: next, updated_at: new Date().toISOString() }).eq('id', ID).select('id');
  if (error || !data?.length) { note.textContent = 'Not saved. Check your connection and try again.'; return; }
  answers = next; note.textContent = 'Saved';
}
function ask(a) {
  return H('div', 'lp-ask', H('h3', '', a.title), ...a.items.map(q => {
    const box = H('input'), note = H('small'); box.value = answers[q.id] || ''; box.placeholder = q.hint; box.maxLength = 300; note.setAttribute('role', 'status');
    box.onchange = () => { const v = box.value.trim(); queue = queue.then(() => save(q.id, v, note)).catch(() => { note.textContent = 'Not saved. Check your connection and try again.'; }); };
    return H('label', '', q.q, box, note);
  }));
}
function draw(p) {
  host.replaceChildren(
    H('h2', 'lp-title', p.title), H('div', 'lp-intro', ...rich(p.intro)),
    H('div', 'lp-row', ...p.columns.map(c => H('section', 'lp-col', H('h3', '', c.day), H('p', 'lp-focus', c.focus),
      ...c.cards.map(k => H('article', 'lp-card ' + k.tone + (k.big ? ' big' : ''), ...rich(k.text))), ...(c.ask ? [ask(c.ask)] : [])))),
    H('h3', 'lp-live', p.eventsTitle),
    H('div', 'lp-row lp-dates', ...p.events.map(d => H('div', 'lp-date' + (d.set ? '' : ' open'), ...rich(d.text)))));
}
async function load() {
  if (host.contains(document.activeElement)) return;
  const { data, error } = await db().from('manager_plans').select('plan,answers').eq('id', ID).maybeSingle();
  if (error || !data) { host.replaceChildren(H('p', 'lp-focus', error ? 'The plan could not load. Tap Launch Plan again.' : 'Sign in to see the plan.')); return; }
  answers = data.answers || {}; draw(data.plan);
}
if (host) document.querySelector('[data-view="launch-plan"]')?.addEventListener('click', load);
