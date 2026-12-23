// Applications: every loan application in one list, with an estimated DTI and a first look at who is strongest.
import { DEFAULTS, score } from './application-score.mjs?v=1';
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.forEach(x => x != null && e.append(x)); return e; };
const usd = n => n ? '$' + Math.round(n).toLocaleString('en-US') : '—';
const tel = p => p.length === 10 ? '(' + p.slice(0, 3) + ') ' + p.slice(3, 6) + '-' + p.slice(6) : 'No phone';
const at = d => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }).format(new Date(d));
// Someone who filled out a second form gets the newest income, and a note about what changed.
const told = l => {
  const a = l.again, income = Number(a?.household_income) || 0, moved = income && income !== l.household_income, low = a?.credit_640_plus === 'No' && l.credit_score >= 640;
  return { income: income || l.household_income, price: l.home_price, credit: l.credit_score,
    newer: moved || low ? 'Newer form says ' + [moved && usd(income) + ' a year (first said ' + usd(l.household_income) + ')', low && 'credit is under 640'].filter(Boolean).join(' and ') : '' };
};
const isTest = l => /\btest|drtglobal|@example\./i.test([l.first_name, l.last_name, l.email].join(' '));
const URL_ = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-application', KEY = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';

export function applications({ client, onCount = () => {} }) {
  const box = H('div', 'mbx apx'), set = { ...DEFAULTS };
  let rows = [], money = null, open = null, filter = null, busy = false;
  const lock = H('div', 'two-factor'), said = H('p', 'note'), hero = H('div', 'card ap-hero'), table = H('div', 'card ap-list'), gate = H('div', 'card ap-gate');
  said.setAttribute('role', 'status'); box.append(hero, gate, table);

  const pull = async () => {
    const ops = await client.from('lead_operations').select('lead_id,application_submitted_at,archived_at').eq('app_started', true).is('deleted_at', null);
    if (ops.error) throw Error(ops.error.message);
    const ids = ops.data.map(o => o.lead_id), leads = ids.length ? await client.from('prephub_leads').select('id,first_name,last_name,email,phone,city,credit_score,household_income,home_price,created_at,again:assessment->latest_booking').in('id', ids) : { data: [] };
    if (leads.error) throw Error(leads.error.message);
    rows = leads.data.filter(l => !isTest(l)).map(l => { const o = ops.data.find(q => q.lead_id === l.id); return { id: l.id, name: [l.first_name, l.last_name].join(' ').trim() || 'No name', phone: String(l.phone || '').replace(/\D/g, '').slice(-10), city: l.city, came: l.created_at, sent: o.application_submitted_at, arc: !!o.archived_at, lead: told(l) }; });
    onCount(rows.filter(r => r.sent && !r.arc).length);
  };
  // The debts and income sit in the encrypted application, so they need the same 6-digit code that opens one.
  const unlock = async () => {
    said.textContent = 'Opening…'; lock.replaceChildren();
    const { data } = await client.auth.getSession(); if (!data.session) { said.textContent = 'Sign in to Manager again.'; return; }
    const r = await fetch(URL_, { method: 'POST', cache: 'no-store', credentials: 'omit', headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + data.session.access_token }, body: JSON.stringify({ action: 'adminSummaries' }) });
    const body = await r.json().catch(() => ({}));
    if (r.status === 403 && /two-factor/i.test(body.error || '')) { said.textContent = ''; await window.dpaTwoFactor({ client, lock, status: said, done: () => unlock().catch(fail) }); return; }
    if (!r.ok) throw Error(body.error || 'The applications could not be opened.');
    money = new Map(body.applications.map(a => [a.leadId, a])); said.textContent = ''; draw();
  };
  const fail = e => { said.textContent = e.message; };

  const field = (name, key, step) => {
    const i = H('input'); Object.assign(i, { type: 'number', min: 0, max: 15, step, value: set[key] });
    i.onchange = () => { const n = Number(i.value); if (i.value !== '' && n >= 0 && n <= 15) set[key] = n; i.value = set[key]; draw(); };
    return H('label', '', name, H('span', '', i, '%'));
  };
  const rate = field('Interest rate', 'rate', .05), tax = field('Taxes + insurance, yearly', 'taxIns', .1);
  const button = (c, f, ...k) => { const b = H('button', c, ...k); b.type = 'button'; b.onclick = f; return b; };

  function detail(r, s) {
    const col = (t, l) => H('div', '', H('h4', '', t), l.length ? H('ul', '', ...l.map(q => H('li', '', q))) : H('p', 'note', 'Nothing open.'));
    const d = H('div', 'ap-more', H('div', 'ap-cols', col('Why', s.why), col('Check on the call', s.check)));
    if (r.sent) { const full = H('div', 'ap-full'); d.append(full); window.mountPrepHubApplicationReview?.(full, client, r.id); }
    return d;
  }
  function draw() {
    const all = rows.map(r => ({ r, s: score({ app: money?.get(r.id) || null, lead: r.lead, submitted: !!r.sent, unlocked: !!money }, set) }));
    const live = all.filter(q => !q.r.arc), tests = { All: () => true, Submitted: q => q.r.sent, 'Not finished': q => !q.r.sent, [money ? 'Prime candidates' : 'Strong so far']: q => q.s.tone === 'good' };
    const f = tests[filter] ? filter : 'All', shown = (f === 'All' ? all : live.filter(tests[f])).sort((a, b) => a.r.arc - b.r.arc || a.s.rank - b.s.rank || (a.s.dti ?? 999) - (b.s.dti ?? 999));
    hero.replaceChildren(H('div', 'ap-top', H('h2', 'cv-wm', 'APPLI', H('span', '', 'CATIONS')), H('div', 'ap-set', rate, tax)),
      H('div', 'ap-tiles', ...Object.entries(tests).map(([t, w]) => { const b = button(f === t ? 'on' : '', () => { filter = t; draw(); }, H('b', '', live.filter(w).length), H('small', '', t)); b.setAttribute('aria-pressed', f === t); return b; })));
    gate.hidden = !!money;
    if (!money && !gate.firstChild) gate.append(H('div', '', H('strong', '', 'Add their debts and income'), H('p', 'note', 'DTI below uses the readiness form and doesn’t include debts yet.')), button('ap-go', () => unlock().catch(fail), 'Unlock'), said, lock);
    const heads = ['Name', 'First look', 'DTI', 'Income / mo', 'Debts / mo', 'Est. house payment', 'Credit', 'Home price', 'Application', 'Phone', ''];
    table.replaceChildren(H('div', 'ap-scroll', H('div', 'ap-r hd', ...heads.map(h => H('span', '', h))), ...shown.flatMap(({ r, s }) => {
      const a = H('a', '', tel(r.phone)); if (r.phone.length === 10) a.href = 'tel:+1' + r.phone;
      const go = button('ap-open', () => { open = open === r.id ? null : r.id; draw(); }, open === r.id ? 'Close' : 'Review'); go.setAttribute('aria-expanded', open === r.id);
      const line = H('div', 'ap-r', H('div', '', H('strong', '', r.name), H('em', '', (r.city || 'No city') + ' · came in ' + at(r.came))), H('div', '', H('span', 'ap-tag ' + s.tone, s.label), r.arc ? H('em', '', 'Archived') : null),
        H('div', 'ap-dti ' + s.tone, s.dti === null ? '—' : Math.round(s.dti) + '%', s.dti !== null && !s.hasDebts ? H('em', '', 'before debts') : null), H('div', '', usd(s.income), s.income && !s.fromApp ? H('em', '', 'readiness form') : null), H('div', '', money ? (s.hasDebts ? usd(s.owed) : money.has(r.id) ? 'None listed' : 'Not started') : 'Locked'),
        H('div', '', usd(s.house)), H('div', '', s.credit || '—'), H('div', '', usd(s.price)), H('div', '', r.sent ? 'Submitted' : H('span', 'red', 'Not finished'), r.sent ? H('em', '', at(r.sent)) : null), H('div', '', a), H('div', '', go));
      return open === r.id ? [line, detail(r, s)] : [line];
    }), ...(shown.length ? [] : [H('p', 'note', 'No applications here yet.')])),
      H('p', 'note ap-foot', 'Estimate only, using credit and home price they told us. FHA-style 30-year loan, 3.5% down unless they gave a loan amount. HOA dues aren’t included. Prime means DTI of 43% or less, credit of 640 or more, and debts listed. You make the decision.'));
  }
  const show = async () => { if (busy) return; busy = true; try { await pull(); draw(); } catch (e) { table.replaceChildren(H('p', 'note', e.message)); } finally { busy = false; } };
  return { box, show, count: () => pull().catch(() => {}) };
}
