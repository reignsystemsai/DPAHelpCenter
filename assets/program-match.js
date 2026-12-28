// The last step of the homepage questions: how many programs a buyer may qualify for, and what to do next.
// Buyers see how many and how much. They never see program names here; their DPA specialist goes over those.
(() => {
  const URL_ = 'https://fklchtsxahepzfzgcqdp.supabase.co/rest/v1/rpc/dpa_match_buyer', KEY = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
  const make = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const FINE = 'Possibilities only, not an approval. Programs are subject to available funds and to you being fully qualified by a lender, and are subject to change at any time.';
  const WHERE = { local: 'Local program', state: 'Statewide program', national: 'Lender program' };
  const GAPS = { credit: 'your credit score', dti: 'your income', job: 'your work history', taxes: 'your tax returns' };
  const named = (l) => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l.at(-1);
  const city = (c) => String(c || '').trim().toLowerCase().replace(/,?\s*(fl|florida|ga|georgia)$/, '').replace(/(^|[\s-])\S/g, (x) => x.toUpperCase());

  async function find(d) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 8000);
    try {
      const r = await fetch(URL_, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY },
        body: JSON.stringify({ p_state: d.state, p_zip: d.zip, p_city: d.city, p_household: d.household_size || 1, p_income: d.household_income, p_price: d.home_price, p_score: d.credit_score, p_work: d.job_history_2yrs === true, p_taxes: d.tax_returns_2yrs === true, p_job: d.hometown_job === true }) });
      return r.ok ? await r.json() : null;
    } catch { return null; } finally { clearTimeout(timer); }
  }

  /** Nothing fits right now. Say so plainly. */
  function none(box, go) {
    const h = make('h2', 'Based on the information you shared, there are currently no matches.', 'big pm-h'); h.tabIndex = -1;
    const next = make('div', '', 'pm-next'), b = make('button', 'Finish PREPHUB', 'dpa-final-btn'); b.type = 'button'; b.onclick = go.prephub; next.append(b);
    box.replaceChildren(make('div', 'Your program match', 'dpa-question-kicker'), h, next);
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  /** m: {count, programs:[{amount, where}], apply}. go: {apply(), prephub()}. gaps: what is still open. */
  function show(box, m, who, gaps, go) {
    if (!m) return false; // the check did not run: never tell a buyer there are no matches
    if (!m.count) return none(box, go);
    const place = city(who.city), n = m.count + (m.count === 1 ? ' program' : ' programs'), first = city(who.name);
    const h = make('h2', m.apply ? `${first ? first + ', you' : 'You'} may qualify for ${n}${place ? ' in ' + place : ''}.` : `Getting ready could open up ${n}${place ? ' in ' + place : ''}.`, 'big pm-h');
    h.tabIndex = -1;
    const list = make('ul', '', 'pm-list');
    for (const p of m.programs.slice(0, 10)) {
      const li = make('li'); li.append(make('span', WHERE[p.where] || 'Program'), make('b', p.amount ? 'Up to ' + money(p.amount) : 'Amount varies')); list.append(li);
    }
    const left = named(gaps.map((g) => GAPS[g]).filter(Boolean));
    const sub = make('p', m.apply ? 'Based on what you told us, here’s how much each one may offer toward your down payment / closing costs.' : `Here’s how much each one may offer. What’s left to work on: ${left || 'a few details'}.`, 'sub');
    const next = make('div', '', 'pm-next'), b = make('button', m.apply ? 'Finish my application' : 'Finish PREPHUB', 'dpa-final-btn'); b.type = 'button'; b.onclick = m.apply ? go.apply : go.prephub;
    next.append(make('p', m.apply ? 'A DPA specialist will be in contact with you shortly. You don’t have to wait. Finish your application now.' : 'Finish your steps in PREPHUB, and a DPA specialist will help you get to the application.'), b);
    box.replaceChildren(make('div', m.apply ? 'Your program match' : 'What you’re working toward', 'dpa-question-kicker'), h, sub, list, next, make('p', FINE, 'pm-fine'));
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }
  window.DpaProgramMatch = { find, show };
})();
