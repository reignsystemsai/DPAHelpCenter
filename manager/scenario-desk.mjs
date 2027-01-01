// DPA Scenario Desk (Dashboards → Scenario Desk): put in one buyer, see every program that fits, what each one requires,
// and which ones can be combined. The matching runs in Supabase (dpa_tool_search); managers only, nothing here is public.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const client = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
const money = n => n == null || n === '' ? '' : '$' + Math.round(Number(n)).toLocaleString('en-US');
export const num = v => { const s = String(v ?? '').replace(/[^\d.]/g, ''); return s === '' ? null : Number(s); };
const tri = v => v === 'yes' ? true : v === 'no' ? false : null;
const safeUrl = u => /^https:\/\//.test(u || '') ? u : '';
const state = { zips: [], leads: [], updates: [], funding: [], watch: [], out: null, clients: [], fha: [], sent: {}, busyId: '', arm: '', note: {}, score: 'all', rich: false, rules: {}, busy: false, error: '', ready: false };

/** "Miami" or "33130" → the ZIP to search with, and the city when a city was typed. */
const cityKey = c => String(c || '').toLowerCase().replace(/\bsaint\b/g, 'st').replace(/\bft\b/g, 'fort').replace(/[^a-z]/g, '');
export function place(text, zips) {
  const t = String(text || '').trim().replace(/,?\s*(fl|florida)$/i, ''), k = cityKey(t);
  if (/^\d{5}$/.test(t)) return zips.some(z => z.zip === t) ? { zip: t, city: null } : null;
  if (!k) return null;
  const hit = zips.find(z => cityKey(z.city) === k) || zips.find(z => (z.cities || []).some(c => cityKey(c) === k));
  return hit ? { zip: hit.zip, city: (hit.cities || []).find(c => cityKey(c) === k) || hit.city } : null;
}
/** Programs split the way the desk shows them. */
export function groups(programs, rules = {}) {
  const known = p => rules[p.slug]?.rules_loaded !== false, of = (...r) => programs.filter(p => r.includes(p.result)), when = p => rules[p.slug]?.opens_on || '9999';
  return { fit: of('POSSIBLE FIT'), later: of('NO FUNDS NOW').filter(known).sort((a, b) => when(a).localeCompare(when(b))), tbd: [...of('NEEDS LENDER APPROVAL', 'NEED INFO'), ...of('NO FUNDS NOW').filter(p => !known(p))], no: of('NO') };
}
/** Florida bond stacks, one entry per local program, best amount first. `options` are the bond programs that can go with it. */
export function bondStacks(stacks) {
  const by = {}; for (const k of (stacks || []).filter(k => k.kind === 'bond')) (by[k.slugs[1]] ||= []).push(k);
  const rank = ['YES', 'LIKELY', 'ASK'];
  return Object.values(by).map(o => { o.sort((a, b) => (b.total || 0) - (a.total || 0)); return { ...o[0], options: o }; })
    .sort((a, b) => rank.indexOf(a.status) - rank.indexOf(b.status) || a.later - b.later || (b.total || 0) - (a.total || 0));
}
export const bestStack = stacks => bondStacks(stacks).find(s => s.status === 'YES' && !s.later && s.total) || bondStacks(stacks).find(s => s.status === 'YES' && s.total) || null;

const FUNDS = { open: ['Funds open', 'ok'], limited: ['Limited funds', 'mid'], paused: ['Paused', 'off'], closed: ['Closed', 'off'], unknown: ['Confirm funds', 'mid'] };
const pill = s => { const [t, c] = FUNDS[s] || FUNDS.unknown; return `<span class="sd-pill ${c}">${t}</span>`; };
const row = (k, v) => v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : '';
const yes = v => v === true ? 'Yes' : v === false ? 'No' : '';

const day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
function rulesFor(p) {
  const r = state.rules[p.slug] || {}, own = r.custom_income_limits || {}, flat = new Set(Object.values(own)).size === 1, county = (r.county_income_limits || {})[state.out?.location?.county];
  const income = r.no_income_cap ? 'No income cap shown' : county ? `Up to ${money(county)} in this county` 
    : flat ? `Up to ${money(Object.values(own)[0])} for any household size` : Object.keys(own).length ? Object.entries(own).map(([n, v]) => `${n} in home ${money(v)}`).join(' · ') : r.max_ami_pct ? `Up to ${r.max_ami_pct}% of area median income` : 'Not loaded yet';
  const link = safeUrl(p.official_url);
  return `<dl class="sd-rules">
    ${row('Assistance', [r.amount_note, p.assistance_type].filter(Boolean).join('. '))}
    ${row('Rate', r.rate_note)}
    ${row('Paying it back', p.repayment)}
    ${row('Income', income)}
    ${row('First-time buyer', yes(r.first_time_required) + (r.first_time_note && r.first_time_required ? `. ${r.first_time_note}` : ''))}
    ${row('Job rule', r.occupation_rule)}
    ${row('Lowest score', r.min_credit)}
    ${row('Highest DTI', r.max_dti && r.max_dti + '%')}
    ${row('Price cap', [money(r.max_price), r.price_note].filter(Boolean).join('. '))}
    ${row('Savings limit', money(r.max_assets))}
    ${row('Buyer puts in', r.buyer_contribution)}
    ${row('Homebuyer class', yes(r.education_required))}
    ${row('Where', [r.city || (r.county ? r.county + ' County' : 'Statewide'), r.coverage_note].filter(Boolean).join('. '))}
    ${row('Other rules', r.other_rules)}
    ${row('Program stacking', p.stack_note)}
    ${row('Funding', p.funding_note)}
    ${row('Opening', [r.opens_on && 'Expected ' + day(r.opens_on), r.opens_note].filter(Boolean).join('. '))}
    ${row('UWM', p.uwm_listed ? ['Approved for ' + (r.uwm_products || []).join(', '), r.uwm_product_note, p.uwm_expires_on && 'through ' + new Date(p.uwm_expires_on + 'T12:00:00').toLocaleDateString('en-US')].filter(Boolean).join('. ') : 'Not on UWM’s approved list')}
    ${row('Call', p.contact)}
    ${row('Source', r.source_note)}
    ${row('Checked', p.last_checked && day(p.last_checked))}
  </dl>${link ? `<a class="sd-link" href="${esc(link)}" target="_blank" rel="noopener">Open the program’s own page</a>` : ''}`;
}
const opens = p => { const d = state.rules[p.slug]?.opens_on; return d ? 'Opens ' + day(d) : 'No date yet'; };
const card = p => `<details class="sd-card"><summary>
    <span class="sd-name"><b>${esc(p.program)}</b><small>${esc(p.agency)}</small></span>
    <span class="sd-amt">${p.est_max_amount != null ? `<small>up to</small>${money(p.est_max_amount)}` : '<small>amount</small>Ask'}</span>
    ${p.result === 'NO FUNDS NOW' ? `<span class="sd-pill mid">${opens(p)}</span>` : pill(p.funding_status)}</summary>
    ${p.result === 'NO FUNDS NOW' && state.rules[p.slug]?.opens_note ? `<p class="sd-open">${esc(state.rules[p.slug].opens_note)}</p>` : ''}
    ${p.why_not?.length ? `<ul class="sd-why">${p.why_not.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    ${rulesFor(p)}
    ${p.to_confirm?.length && !p.why_not?.length ? `<div class="sd-check"><b>Confirm first</b><ul>${p.to_confirm.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
  </details>`;
/** Newest first, one line per program and kind, so a daily scan never floods the desk. */
export function recent(updates, max = 6) {
  const seen = new Set();
  return updates.filter(u => { const k = (u.program_slug || u.what) + u.kind; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, max);
}
const KIND = { opened: 'ok', 'new program': 'ok', 'opening soon': 'mid', 'running low': 'off', closed: 'off', paused: 'off', 'rule change': 'mid', correction: 'mid' };
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
function tracking() {
  const u = recent(state.updates), f = state.funding, last = f[f.length - 1], w = state.watch, soon = w.filter(p => p.uwm_listed && p.rules_loaded).filter(p => p.opens_on || (p.opens_note && ['closed', 'paused'].includes(p.funding_status)));
  const open = w.filter(p => p.funding_status === 'open').length, shut = w.filter(p => ['closed', 'paused'].includes(p.funding_status)).length;
  if (!u.length && !last && !w.length) return '';
  const pct = last?.amount_total ? Math.round(last.amount_left / last.amount_total * 100) : 0, m = n => '$' + Math.round(n / 1e6) + 'M';
  return `<details class="sd-sec sd-track"><summary><h3>Program watch</h3><em>${open} open · ${shut} closed or paused</em><i>${u.length}</i></summary>
    <div class="sd-watch">
      ${last ? `<div><h4>Hometown Heroes money left</h4><strong>${last.is_floor ? 'Over ' : ''}${m(last.amount_left)}</strong><small>of ${m(last.amount_total)} · ${day(last.as_of)}</small>
        <div class="sd-bar" role="img" aria-label="${pct}% left"><b style="width:${pct}%"></b></div>
        <ul>${f.slice(-5).map(x => `<li><span>${day(x.as_of)}</span><b>${x.is_floor ? 'over ' : ''}${m(x.amount_left)}</b></li>`).join('')}</ul></div>` : ''}
      ${soon.length ? `<div><h4>Opening dates</h4><ul class="sd-soon">${soon.sort((a, b) => (a.opens_on || '9').localeCompare(b.opens_on || '9')).map(p => `<li><b>${esc(p.name)}</b><span>${esc(p.agency)}</span><span>${p.opens_on ? 'Expected ' + day(p.opens_on) : esc(p.opens_note)}</span></li>`).join('')}</ul></div>` : ''}
      <div><h4>Latest changes</h4>${u.length ? `<ul class="sd-news">${u.map(x => `<li><span class="sd-pill ${KIND[x.kind] || 'mid'}">${esc(cap(x.kind))}</span><small>${day(x.found_on)}</small><p>${esc(x.what)}${x.needs_review ? ' <b>Needs your review.</b>' : ''}</p></li>`).join('')}</ul>` : '<p>No changes found.</p>'}</div>
    </div></details>`;
}
const section = (title, list, open, note = '') => !list.length ? '' : `<details class="sd-sec"${open ? ' open' : ''}><summary><h3>${title}</h3><i>${list.length}</i></summary>${note ? `<p>${note}</p>` : ''}${list.map(card).join('')}</details>`;

const TAG = { YES: ['Stacks', 'ok'], LIKELY: ['Allowed, confirm third spot', 'mid'], ASK: ['Ask first', 'mid'], NO: ['Do not stack', 'off'] };
const tag = k => `<span class="sd-pill ${k.later ? 'mid' : TAG[k.status][1]}">${k.later ? (k.opens_on ? 'Opens ' + day(k.opens_on) : 'No opening date yet') : TAG[k.status][0]}</span>`;
const bondRow = s => `<details class="sd-card"><summary><span class="sd-name"><b>Florida bond + ${esc(s.programs[1])}</b><small>${s.status === 'YES' ? 'This program works with the bond' : s.status === 'LIKELY' ? 'Other help is allowed' : 'Nothing in writing yet'}</small></span>
    <span class="sd-amt">${s.total ? `<small>together, up to</small>${money(s.total)}` : '<small>amount</small>Ask'}</span>${tag(s)}</summary>
    <ol class="sd-lien"><li><b>Florida Housing first mortgage</b><span>${s.loan_after ? 'About ' + money(s.loan_after) : ''}</span></li>
      <li><b>Florida bond assistance, pick one</b>${s.options.map(o => `<span>${esc(o.programs[0])}: ${o.amounts[0] ? money(o.amounts[0]) : 'ask'}${o.total ? `, ${money(o.total)} together` : ''}</span>`).join('')}</li>
      <li><b>${esc(s.programs[1])}</b><span>${s.amounts[1] ? 'Up to ' + money(s.amounts[1]) : 'Ask for the amount'}</span></li></ol>
    <p class="sd-open">${esc(s.why)}${s.contact ? ' <b>Call: ' + esc(s.contact) + '</b>' : ''}</p></details>`;
const pairRow = s => `<div class="sd-stack"><div class="sd-pair"><b>${esc(s.programs[0])}</b><em>+</em><b>${esc(s.programs[1])}</b></div>
    <span class="sd-amt">${s.total && s.status !== 'NO' ? `<small>together, up to</small>${money(s.total)}` : ''}</span>${tag(s.status === 'NO' ? { ...s, later: false } : s)}<p>${esc(s.why)}</p></div>`;
function stacking(all) {
  const b = bondStacks(all), sure = b.filter(s => s.status === 'YES'), ask = b.filter(s => s.status !== 'YES'), local = all.filter(s => s.kind === 'local').sort((x, y) => (x.status === 'NO') - (y.status === 'NO'));
  if (!b.length && !local.length) return '';
  return `<details class="sd-sec" open><summary><h3>Program stacking</h3><i>${sure.length}</i></summary>
    <p>Florida bond money sits second and the local program sits third. More help means a smaller first mortgage. Loan amounts assume about 5% in closing costs.</p>
    ${sure.map(bondRow).join('') || '<p>No local program here says in writing that it stacks with the Florida bond. See the ones to ask below.</p>'}
    ${ask.length ? `<details class="sd-more"><summary><b>Florida bond stacks to ask about</b><small>${ask.length}</small></summary>${ask.map(bondRow).join('')}</details>` : ''}
    ${local.length ? `<details class="sd-more"><summary><b>Local programs together, no bond</b><small>${local.length}</small></summary>${local.map(pairRow).join('')}</details>` : ''}</details>`;
}

/** Clients who have not been sent their programs in the last 7 days and have something to send. */
export const GOOD_INCOME = 70000;
/** Client filter: score range, and income of $70,000 or more. */
export const wanted = (c, score, rich) => { const s = c.lead.credit_score || 0; return (score === 'all' || (score === '640' ? s >= 640 : score === '580' ? s >= 580 && s < 600 : s >= 600 && s < 640)) && (!rich || (c.lead.household_income || 0) >= GOOD_INCOME); };
export const canSend = (c, sent, now = Date.now()) => !c.missing && !c.archived && c.programs.length > 0 && !(sent[c.lead_id] && now - new Date(sent[c.lead_id]) < 7 * 864e5);
/** 580 to 599: FHA takes 580 and up with 3.5% down. Same rule as the website: $5,000 or more saved, home price up to 4.5 times income. */
export const SAVED = { 0: ['$0 saved', 0], '1-2500': ['Under $2,500 saved', 0], '2500-5000': ['$2,500 to $5,000 saved', 2500], '5000-10000': ['$5,000 to $10,000 saved', 5000], '10000-15000': ['$10,000 to $15,000 saved', 10000], '15000-20000': ['$15,000 to $20,000 saved', 15000], '20000+': ['$20,000+ saved', 20000], '20000-30000': ['$20,000 to $30,000 saved', 20000], '30000-50000': ['$30,000 to $50,000 saved', 30000], '50000+': ['$50,000+ saved', 50000] };
/** The exact amount from the website slider when we have it. */
const savedOf = a => a?.savings_range && Number.isFinite(a.savings_amount) && a.savings_amount < 50000 ? ['$' + a.savings_amount.toLocaleString('en-US') + ' saved', a.savings_amount] : SAVED[a?.savings_range];
export const PAY = { w2: 'W-2', 1099: '1099', both: 'W-2 and 1099' };
export function fhaCall(l) {
  const price = Number(l.home_price) || 0, saved = savedOf(l.assessment), down = Math.round(price * 0.035);
  const papers = /^(employed|switched|recent_college|yes)/i.test(l.employment_history || '') && /2.?_?years/i.test(l.tax_return_history || '');
  const enough = saved && saved[1] >= 5000;
  const fits = price > 0 && price <= (Number(l.household_income) || 0) * 4.5 && price * 0.965 <= 541287;
  const top = Number.isFinite(l.assessment?.savings_amount) && saved && saved[1] < 50000 ? saved[1] : { 0: 0, '1-2500': 2500, '2500-5000': 5000, '5000-10000': 10000, '10000-15000': 15000, '15000-20000': 20000 }[l.assessment?.savings_range], gap = price && top !== undefined ? down + 1000 - top : 0;
  // Same rule as the website: $5,000 or more away, savings comes first. Closer than that, a heads up and keep them moving.
  const short = gap <= 0 ? '' : top === 0 || gap >= 5000 ? top === 0 ? 'They have $0 saved.' : 'They’re $5,000 or more short.' : 'Keep them moving, and give them a heads up on savings.';
  const step = !price ? 'price' : !papers ? 'papers' : !fits ? 'income' : !saved ? 'ask' : !enough ? 'boost' : gap >= 5000 ? 'save' : 'ready';
  return { step, down, papers, short };
}
const FHA = { ready: ['Ready for FHA', 'Go now. They have $5,000 or more saved. Send them to the application.'], save: ['Savings first', 'The rest lines up for FHA. They need to build their savings before the application.'], ask: ['Ask savings', 'Ask how much they have saved. The rest lines up for FHA.'], boost: ['Get to 600', 'Under $5,000 saved. Getting to 600 could open down payment assistance.'], income: ['Home price too high', 'Talk about a lower home price. This one looks high for their income or for the FHA limit.'], papers: ['Work or taxes first', 'Two years of work and tax returns still need to be finished.'], price: ['Needs home price', 'Add their home price to their record.'] };
const FHA_ORDER = Object.keys(FHA);
const fhaRow = l => { const f = fhaCall(l), [pill, say] = FHA[f.step], a = l.assessment || {};
  return `<details class="sd-card"><summary><span class="sd-name"><b>${esc(`${l.first_name || ''} ${l.last_name || ''}`.trim() || 'No name')}</b><small>${esc([l.city, l.credit_score + ' score', l.household_income && money(l.household_income) + ' income', savedOf(a)?.[0], PAY[a.pay_type]].filter(Boolean).join(' · '))}</small></span>
    <span class="sd-amt">${f.down ? `<small>3.5% down</small>${money(f.down)}` : ''}</span><span class="sd-pill ${f.step === 'ready' ? 'ok' : 'mid'}">${pill}</span></summary>
    <p class="sd-open"><b>${say}</b>${l.home_price ? ` Home price ${money(l.home_price)}, so ${money(f.down)} down plus closing costs.` : ''}${f.short ? ` ${f.short} They need at least ${money(f.down + 1000)} with the appraisal and inspection. It may be a gift.` : ''}${l.credit_score === 580 ? ' 580 is the lowest the form allows, so confirm the score.' : ''}</p></details>`; };

/** What a 600 to 639 client can get today against what a 640 score would add. */
export function nowVs640(c) {
  const top = l => l.reduce((m, p) => Math.max(m, p.amount || 0), 0), open = c.programs.filter(p => !p.later), gain = c.gain_640 || [];
  const now = top(open), sure = Math.max(top(gain.filter(p => !p.job)), c.stack_640 || 0), job = top(gain.filter(p => p.job));
  return { count: open.length, now, sure, job, adds: gain.length, call: sure > now ? 'wait' : job > now ? 'job' : 'now' };
}
const ADVICE = { now: 'Go now. The biggest amount is already open at this score.', job: 'Ask about their job. If it fits Hometown Heroes, 640 brings more. If not, go now.', wait: 'Tell them about 640. It could bring more than they can get today.' };
const versus = c => { const v = nowVs640(c); return `<div class="sd-vs"><div><small>At ${c.lead.credit_score} today</small><b>${v.now ? 'Up to ' + money(v.now) : 'Ask'}</b><span>${v.count} program${v.count === 1 ? '' : 's'} fit</span></div>
    <div><small>At 640</small><b>${v.adds} more</b><span>${[v.sure && 'Up to ' + money(v.sure) + (c.stack_640 >= v.sure ? ' stacked' : ''), v.job && money(v.job) + ' if the job fits'].filter(Boolean).join(' · ') || 'No new money'}</span></div>
    <p><b>${ADVICE[v.call]}</b> ${c.ready_now ? '' : 'Work history or tax returns still need to be finished first. '}Confirm funds before you quote.</p></div>`; };
const GROUP = { ready: ['Ready at 100%', 'Gets “Programs you may qualify for”, with a button to finish the application.'], almost: ['640+ score, not at 100% yet', 'Gets “What 100% could open up for you”, with a button to finish PREPHUB.'], credit: ['600 to 639, your call list', 'What they can get now, and what 640 would add. Their PREPHUB tracks don’t change.'] };
const clientRow = c => {
  const l = c.lead, when = state.sent[c.lead_id], ok = canSend(c, state.sent), stack = bestStack(c.stacks), busy = state.busyId === c.lead_id;
  return `<details class="sd-card"><summary><span class="sd-name"><b>${esc(`${l.first_name || ''} ${l.last_name || ''}`.trim() || 'No name')}${l.assessment?.owner_test ? ' (test)' : ''}</b><small>${esc([l.city, (l.current_readiness_score ?? 0) + '% ready', l.credit_score && l.credit_score + ' score', l.household_income && money(l.household_income) + ' income', SAVED[l.assessment?.savings_range]?.[0], PAY[l.assessment?.pay_type]].filter(Boolean).join(' · '))}</small></span>
    <span class="sd-amt">${c.missing ? '' : `<small>programs</small>${c.programs.length}`}</span>
    <span class="sd-pill ${c.archived || when ? 'mid' : c.missing ? 'off' : 'ok'}">${when ? 'Sent ' + new Date(when).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : c.missing ? 'Needs ' + c.missing : c.archived ? 'Archived' : c.bucket === 'credit' && c.ready_now ? 'Ready now' : 'Not sent'}</span></summary>
    ${c.programs.length ? `<div class="sd-tags">${c.programs.map(p => `<span>${esc(p.name)}${p.amount ? ' · ' + money(p.amount) : ''}${p.later ? ' · ' + (p.opens_on ? 'opens ' + day(p.opens_on) : 'closed now') : ''}${p.job ? ' · if the job fits' : ''}${p.conventional ? ' · conventional' : ''}</span>`).join('')}</div>` : ''}
    ${c.bucket === 'credit' && !c.missing ? versus(c) : ''}
    ${c.archived ? '<p class="sd-open">Archived. Restore this client before sending.</p>' : ''}
    ${stack ? `<p class="sd-open">Best stack: Florida bond + ${esc(stack.programs[1])}, up to ${money(stack.total)} together.</p>` : ''}
    ${c.missing ? `<p class="sd-open">Add their ${esc(c.missing)} to their record and this fills in.</p>` : `<div class="sd-act"><button type="button" data-see="${c.lead_id}" ${busy ? 'disabled' : ''}>See the email</button>${ok ? `<button type="button" class="red" data-send="${c.lead_id}" ${busy ? 'disabled' : ''}>${busy ? 'Working…' : state.arm === c.lead_id ? 'Tap again to send' : 'Send programs'}</button>` : ''}</div>`}
    ${state.note[c.lead_id] ? `<p class="sd-open" role="status">${esc(state.note[c.lead_id])}</p>` : ''}</details>`;
};
function clients() {
  if (!state.clients.length) return '';
  const shown = state.clients.filter(c => wanted(c, state.score, state.rich));
  const fha = (state.fha || []).filter(l => wanted({ lead: l }, state.score, state.rich)).sort((a, b) => FHA_ORDER.indexOf(fhaCall(a).step) - FHA_ORDER.indexOf(fhaCall(b).step) || (b.household_income || 0) - (a.household_income || 0));
  return `<details class="sd-sec sd-clients"><summary><h3>Client programs</h3><em>${state.clients.filter(c => canSend(c, state.sent)).length} not sent yet</em><i>${state.clients.length}</i></summary>
    <p>Every Florida client with a 600+ score, matched to programs. Household size isn’t on file, so income limits are checked at the strictest size, one person.</p>
    <div class="sd-filter" role="group" aria-label="Filter clients">${[['all', 'All'], ['640', '640 and up'], ['600', '600 to 639'], ['580', '580 to 599 FHA']].map(([v, t]) => `<button type="button" data-score="${v}" aria-pressed="${state.score === v}">${t}</button>`).join('')}<button type="button" data-rich="1" aria-pressed="${state.rich}">$70,000+ income</button><small>${shown.length + fha.length} shown</small></div>
    ${shown.length + fha.length ? '' : '<p>No clients match this filter.</p>'}
    ${Object.entries(GROUP).map(([k, [title, sub]]) => { const list = shown.filter(c => c.bucket === k).sort((a, b) => a.archived - b.archived || (k === 'credit' && b.ready_now - a.ready_now) || (b.lead.household_income || 0) - (a.lead.household_income || 0)), todo = list.filter(c => canSend(c, state.sent) && !c.lead.assessment?.owner_test);
      return !list.length ? '' : `<div class="sd-group"><div class="sd-ghead"><div><b>${title}</b><small>${sub}</small></div>${todo.length ? `<button type="button" class="red" data-all="${k}" ${state.busyId ? 'disabled' : ''}>${state.busyId === k ? 'Sending…' : state.arm === k ? `Tap again to send ${todo.length}` : `Send to all ${todo.length}`}</button>` : ''}</div>${state.note[k] ? `<p role="status">${esc(state.note[k])}</p>` : ''}${list.map(clientRow).join('')}</div>`; }).join('')}
    ${fha.length ? `<div class="sd-group"><div class="sd-ghead"><div><b>580 to 599, FHA list</b><small>FHA takes 580 and up with 3.5% down. Nothing is emailed from here.</small></div></div>${fha.map(fhaRow).join('')}</div>` : ''}
  </details>`;
}
function showClients(fresh = false) {
  const box = document.getElementById('sdClients'); if (!box) return;
  const open = [...box.querySelectorAll('details')].map(d => d.open); box.innerHTML = clients();
  box.querySelectorAll('details').forEach((d, i) => { if (open[i] && (!fresh || i === 0)) d.open = true; });
}
async function call(action, id) {
  const { data, error } = await client().functions.invoke('program-possibilities', { body: { action, lead_id: id } });
  if (!error) return data;
  let m = ''; try { m = (await error.context.json()).error; } catch { /* no details came back */ }
  throw Error(m || 'It didn’t go through. Try again.');
}
async function sendOne(id) { await call('send', id); state.sent[id] = new Date().toISOString(); }
async function clientClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.score || b.dataset.rich) { if (b.dataset.rich) state.rich = !state.rich; else state.score = b.dataset.score; state.arm = ''; showClients(true); return; }
  const { see, send, all } = b.dataset, key = see || send || all; if (!key || state.busyId) return;
  if (!see && state.arm !== key) { state.arm = key; showClients(); setTimeout(() => { if (state.arm === key) { state.arm = ''; showClients(); } }, 6000); return; }
  state.arm = ''; state.note = {}; state.busyId = key; showClients();
  try {
    if (see) mail(await call('preview', see), see);
    else if (send) { await sendOne(send); state.note[send] = 'Sent.'; }
    else {
      const todo = state.clients.filter(c => c.bucket === all && wanted(c, state.score, state.rich) && canSend(c, state.sent) && !c.lead.assessment?.owner_test); let n = 0; const no = [];
      for (const c of todo) { try { await sendOne(c.lead_id); n++; } catch (x) { no.push(`${c.lead.first_name || 'A client'}: ${x.message}`); } }
      state.note[all] = `Sent ${n} of ${todo.length}.${no.length ? ' Not sent: ' + no.join(' ') : ''}`;
    }
  } catch (x) { state.note[key] = x.message; }
  state.busyId = ''; showClients();
}
function mail(m, id) {
  const d = document.createElement('dialog'); d.className = 'sd-mail';
  d.innerHTML = `<div class="sd-mhead"><div><small>To ${esc(m.to)}</small><b>${esc(m.subject)}</b></div><button type="button" aria-label="Close">Close</button></div><iframe title="Email preview" sandbox=""></iframe>`;
  d.querySelector('iframe').srcdoc = m.html; d.querySelector('button').onclick = () => d.close(); d.onclick = e => { if (e.target === d) d.close(); }; d.onclose = () => d.remove();
  document.body.append(d); d.showModal();
}

function results() {
  if (state.error) return `<div class="sd-panel sd-msg">${esc(state.error)}</div>`;
  if (state.busy) return '<div class="sd-panel sd-msg">Checking every program…</div>';
  const o = state.out; if (!o) return '<div class="sd-panel sd-msg">Put in the buyer’s scenario, then tap Show programs.</div>';
  const g = groups(o.programs, state.rules), stacks = o.stacks || [], best = bestStack(stacks), f = o.fha_basics, top = g.fit.reduce((m, p) => Math.max(m, p.est_max_amount || 0), 0);
  const city = o.location?.possible_cities?.length === 1 ? o.location.possible_cities[0] : o.location?.county + ' County';
  return `<div class="sd-top"><div><small>${esc(city)}</small><strong>${g.fit.length}</strong><span>programs could fit</span></div>
      <div><small>Largest single program</small><strong>${top ? money(top) : '—'}</strong><span>before the 105% loan limit</span></div>
      <div><small>Best program stack</small><strong>${best ? money(best.total) : '—'}</strong><span>${best ? 'Florida bond + ' + esc(best.programs[1]) + (best.later ? (best.opens_on ? ', opens ' + day(best.opens_on) : ', closed now') : '') : 'none confirmed in writing here'}</span></div>
      ${f ? `<div><small>FHA basics</small><strong class="sd-word">${{ 'LOOKS OK': 'Looks OK', CHECK: 'Check', NO: 'No' }[f.result]}</strong><span>${esc(f.notes.filter(n => !/minimum score$/.test(n)).join('. ') || 'on a ' + money(f.loan_used) + ' loan')}</span></div>` : ''}</div>
    ${section('Programs that fit', g.fit, true) || '<div class="sd-panel sd-msg">Nothing with money available fits this buyer today. Check the programs opening later.</div>'}
    ${stacking(stacks)}
    ${section('Fits, opening later', g.later, true, 'This buyer fits. The money is out right now.')}
    ${section('Does not fit', g.no, false)}
    ${section('To be determined', g.tbd, false, 'These exist, but we can’t use them yet: not on UWM’s list, or still missing rules.')}
    <p class="sd-fine">Program possibilities only. Subject to full qualification by a lender and program funding.</p>`;
}

const field = (k, label, html) => `<label class="sd-f"><span>${label}</span>${html}</label>`;
const pick = (k, opts) => `<select data-k="${k}">${opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`;
const YN = [['', 'Not sure'], ['yes', 'Yes'], ['no', 'No']];
function render() {
  const host = document.getElementById('scenarioDesk'); if (!host) return;
  host.innerHTML = `<div id="sdTrack">${tracking()}</div><div id="sdClients">${clients()}</div><div class="hs-top"><h2>SCENARIO <span>DESK</span></h2><em>One buyer in, every program out</em></div>
    <form class="sd-panel sd-form" autocomplete="off">
      ${field('lead', 'Load a client (optional)', '<input data-k="lead" list="sdLeads" placeholder="Start typing a name"><datalist id="sdLeads"></datalist>')}
      ${field('where', 'Where do they want to buy?', '<input data-k="where" list="sdCities" placeholder="Miami, or a ZIP" required><datalist id="sdCities"></datalist>')}
      ${field('price', 'Home price', '<input data-k="price" inputmode="numeric" placeholder="$300,000" required>')}
      ${field('income', 'Household income, yearly', '<input data-k="income" inputmode="numeric" placeholder="$70,000" required>')}
      ${field('adults', 'Adults in the home', pick('adults', [1, 2, 3, 4, 5, 6].map(n => [n, n])))}
      ${field('kids', 'Children in the home', pick('kids', [0, 1, 2, 3, 4, 5, 6, 7].map(n => [n, n])))}
      ${field('score', 'Middle credit score', '<input data-k="score" inputmode="numeric" placeholder="640">')}
      ${field('product', 'Loan type', pick('product', [['FHA', 'FHA'], ['Conventional', 'Conventional'], ['VA', 'VA'], ['USDA', 'USDA']]))}
      ${field('first', 'First-time buyer?', pick('first', [['yes', 'Yes'], ['no', 'No'], ['', 'Not sure']]))}
      ${field('job', 'Hometown Heroes job?', pick('job', YN))}
      ${field('work', 'Two years of job history?', pick('work', YN))}
      ${field('vet', 'Military or veteran?', pick('vet', [['no', 'No'], ['yes', 'Yes']]))}
      ${field('dti', 'DTI %', '<input data-k="dti" inputmode="decimal" placeholder="Optional">')}
      ${field('assets', 'Savings', '<input data-k="assets" inputmode="numeric" placeholder="Optional">')}
      ${field('binc', 'Income of people on the loan', '<input data-k="binc" inputmode="numeric" placeholder="If different">')}
      <button class="primary" type="submit">Show programs</button></form>
    <div id="sdOut" aria-live="polite">${results()}</div>`;
  const form = host.querySelector('form'), el = k => form.querySelector(`[data-k="${k}"]`);
  document.getElementById('sdClients').onclick = clientClick;
  form.onsubmit = e => { e.preventDefault(); run(k => el(k).value); };
  el('lead').onchange = () => {
    const l = state.leads.find(x => x.label === el('lead').value); if (!l) return;
    el('where').value = place(l.city, state.zips) ? l.city : (l.zip || ''); el('price').value = money(l.home_price); el('income').value = money(l.household_income); el('score').value = l.credit_score || '';
    el('work').value = /less than|in_and_out/i.test(l.employment_history || '') ? 'no' : l.employment_history ? 'yes' : '';
  };
  ['price', 'income', 'assets', 'binc'].forEach(k => { el(k).onblur = () => { el(k).value = money(num(el(k).value)); }; });
  lists();
}
function lists() {
  const c = document.getElementById('sdCities'), l = document.getElementById('sdLeads'); if (!c) return;
  c.innerHTML = [...new Set(state.zips.flatMap(z => z.cities || []))].sort().map(x => `<option value="${esc(x)}">`).join('');
  l.innerHTML = state.leads.map(x => `<option value="${esc(x.label)}">`).join('');
}
const show = () => { const o = document.getElementById('sdOut'); if (o) o.innerHTML = results(); };

async function run(v) {
  await load();
  const at = place(v('where'), state.zips), price = num(v('price')), income = num(v('income'));
  state.out = null; state.error = !at ? 'I don’t have that Florida city or ZIP. Try the city name or a 5-digit ZIP.' : !price || income == null ? 'Add the home price and the household income.' : '';
  if (state.error) return show();
  state.busy = true; show();
  const { data, error } = await client().rpc('dpa_tool_search', {
    p_zip: at.zip, p_city: at.city, p_household: Math.min(8, Number(v('adults')) + Number(v('kids'))), p_income: income, p_price: price, p_product: v('product'),
    p_first_time: tri(v('first')), p_credit: num(v('score')), p_dti: num(v('dti')), p_assets: num(v('assets')), p_veteran: v('vet') === 'yes',
    p_hometown_job: v('vet') === 'yes' ? true : tri(v('job')), p_borrower_income: num(v('binc')) });
  if (!error && data?.programs?.length) {
    const r = await client().from('dpa_tool_programs').select('*').in('slug', data.programs.map(p => p.slug));
    state.rules = Object.fromEntries((r.data || []).map(x => [x.slug, x]));
  }
  if (!error && data?.fha_basics && v('work') !== 'yes') {
    const f = data.fha_basics; f.notes = [...f.notes, v('work') === 'no' ? 'Under two years of job history: lender must review' : 'Job history not confirmed'];
    if (f.result === 'LOOKS OK') f.result = 'CHECK';
  }
  state.busy = false; state.out = error ? null : data; state.error = error ? 'Could not check programs: ' + error.message : ''; show();
}
let loading = null;
const load = () => state.ready ? Promise.resolve() : (loading ||= fetchLists().finally(() => { loading = null; }));
async function fetchLists() {
  const db = client(); if (!db) return;
  const [z, l, u, f, w] = await Promise.all([db.from('dpa_tool_zips').select('zip,city,county,cities').order('zip').limit(1000),
    db.from('prephub_leads').select('first_name,last_name,city,zip,home_price,household_income,credit_score,employment_history,assessment').order('created_at', { ascending: false }).limit(500),
    db.from('dpa_tool_updates').select('program_slug,found_on,kind,what,needs_review').order('found_on', { ascending: false }).order('id', { ascending: false }).limit(40),
    db.from('dpa_tool_funding_history').select('as_of,amount_left,amount_total,is_floor').eq('program_slug', 'fl-hometown').order('as_of').limit(200),
    db.from('dpa_tool_programs').select('slug,name,agency,uwm_listed,rules_loaded,funding_status,opens_on,opens_note').eq('watch_daily', true)]);
  if (z.error) { state.error = 'Could not load the city list: ' + z.error.message; return show(); }
  state.zips = z.data || []; if (!state.zips.length) return; // not signed in yet; the next click or focus tries again
  state.ready = true;
  state.updates = u.data || []; state.funding = f.data || []; state.watch = w.data || [];
  const track = document.getElementById('sdTrack'); if (track) track.innerHTML = tracking();
  const ran = await db.rpc('dpa_tool_run_clients');
  if (ran.error) console.error('client programs', ran.error.message);
  const [c, s, fh] = await Promise.all([db.from('dpa_client_programs').select('*,lead:prephub_leads(first_name,last_name,city,credit_score,household_income,current_readiness_score,assessment)').limit(500),
    db.from('lead_communications').select('lead_id,occurred_at').eq('template_key', 'program_possibilities').order('occurred_at').limit(1000),
    db.from('prephub_leads').select('first_name,last_name,city,home_price,household_income,credit_score,employment_history,tax_return_history,assessment,lead_operations(archived_at,deleted_at,purging_at)').gte('credit_score', 580).lte('credit_score', 599).limit(500)]);
  if (fh.error) console.error('fha list', fh.error.message);
  state.fha = (fh.data || []).filter(l => l.assessment?.owner_test !== true && l.assessment?.owner_test !== 'true' && !(l.lead_operations && [].concat(l.lead_operations).some(o => o.archived_at || o.deleted_at || o.purging_at)));
  state.clients = (c.data || []).filter(x => x.lead).sort((a, b) => b.programs.length - a.programs.length); state.sent = Object.fromEntries((s.data || []).map(x => [x.lead_id, x.occurred_at])); showClients();
  const seen = {};
  state.leads = (l.data || []).filter(x => x.assessment?.is_test !== true && (x.first_name || x.last_name)).map(x => { const n = `${x.first_name || ''} ${x.last_name || ''}`.trim(); seen[n] = (seen[n] || 0) + 1; return { ...x, label: seen[n] > 1 ? `${n} (${seen[n]})` : n }; });
  lists();
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', e => { if (e.target.closest('[data-view="scenario-desk"]')) load(); });
  window.addEventListener('prephub-manager-authenticated', load);
  render(); load();
  document.getElementById('scenarioDesk')?.addEventListener('focusin', load);
}
