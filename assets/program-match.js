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

  // FHA takes 580 and up with 3.5% down. Closing costs are figured at 3% of the price. The loan has to fit the 2026 base FHA limit.
  const FHA_DOWN = 0.035, CLOSING = 0.03, FHA_LIMIT = 541287, SAVED = { 0: 0, '2500-5000': 2500, '5000-10000': 5000, '10000-15000': 10000, '15000-20000': 15000, '20000+': 20000 };
  const papers = (d) => d.job_history_2yrs === true && d.tax_returns_2yrs === true;
  function fha(d) {
    const price = Number(d.home_price), saved = SAVED[d.savings_range] ?? 0;
    // $20,000+ has no top, so it only has to cover the down payment. Every other range has to cover both.
    const enough = d.savings_range === '20000+' ? saved >= price * FHA_DOWN : saved >= price * (FHA_DOWN + CLOSING);
    return papers(d) && enough && price * (1 - FHA_DOWN) <= FHA_LIMIT && price <= d.household_income * 4.5;
  }

  /** 580 to 599: an FHA loan now when they have enough saved, or what 600 opens. Everyone else: the program match. */
  async function find(d) {
    if (!(d.credit_score >= 580 && d.credit_score < 600)) return ask(d);
    if (fha(d)) return { count: 1, programs: [], apply: true, track: 'fha', price: Number(d.home_price) };
    const m = papers(d) ? await ask({ ...d, credit_score: 600 }) : null;
    return m?.count ? { ...m, apply: false, track: 'close' } : ask(d);
  }

  async function ask(d) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 8000);
    try {
      const r = await fetch(URL_, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY },
        body: JSON.stringify({ p_state: d.state, p_zip: d.zip, p_city: d.city, p_household: d.household_size || 1, p_income: d.household_income, p_price: d.home_price, p_score: d.credit_score, p_work: d.job_history_2yrs === true, p_taxes: d.tax_returns_2yrs === true, p_job: d.hometown_job === true }) });
      return r.ok ? await r.json() : null;
    } catch { return null; } finally { clearTimeout(timer); }
  }

  /** 580 to 599 with enough saved. */
  function loan(box, m, who, go) {
    const first = city(who.name), h = make('h2', `${first ? first + ', you' : 'You'} may qualify for an FHA home loan now.`, 'big pm-h'); h.tabIndex = -1;
    const next = make('div', '', 'pm-next'), b = make('button', 'Finish my application', 'dpa-final-btn'); b.type = 'button'; b.onclick = go.apply;
    next.append(make('p', 'A DPA specialist will be in contact with you shortly. You don’t have to wait. Finish your application now.'), b);
    box.replaceChildren(make('div', 'Your match', 'dpa-question-kicker'), h,
      make('p', `FHA loans start at 3.5% down. On a ${money(m.price)} home, that’s ${money(m.price * FHA_DOWN)}, plus closing costs.`, 'sub'), next,
      make('p', 'This is not an approval. You must be fully qualified by a lender, and loan terms are subject to change at any time.', 'pm-fine'));
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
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
    if (m.track === 'fha') return loan(box, m, who, go);
    const close = m.track === 'close', place = city(who.city), n = m.count + (m.count === 1 ? ' program' : ' programs'), first = city(who.name);
    const h = make('h2', m.apply ? `${first ? first + ', you' : 'You'} may qualify for ${n}${place ? ' in ' + place : ''}.` : close ? 'You’re close. Getting to 600 could open up down payment assistance.' : `Getting ready could open up ${n}${place ? ' in ' + place : ''}.`, 'big pm-h');
    h.tabIndex = -1;
    const list = make('ul', '', 'pm-list');
    for (const p of m.programs.slice(0, 10)) {
      const li = make('li'); li.append(make('span', WHERE[p.where] || 'Program'), make('b', p.amount ? 'Up to ' + money(p.amount) : 'Amount varies')); list.append(li);
    }
    const left = named(gaps.map((g) => GAPS[g]).filter(Boolean));
    const sub = make('p', m.apply ? 'Based on what you told us, here’s how much each one may offer toward your down payment / closing costs.' : close ? `At a 600 credit score, you may qualify for ${n}${place ? ' in ' + place : ''}. Here’s how much each one may offer.` : `Here’s how much each one may offer. What’s left to work on: ${left || 'a few details'}.`, 'sub');
    const next = make('div', '', 'pm-next'), b = make('button', m.apply ? 'Finish my application' : 'Finish PREPHUB', 'dpa-final-btn'); b.type = 'button'; b.onclick = m.apply ? go.apply : go.prephub;
    next.append(make('p', m.apply ? 'A DPA specialist will be in contact with you shortly. You don’t have to wait. Finish your application now.' : 'Finish your steps in PREPHUB, and a DPA specialist will help you get to the application.'), b);
    box.replaceChildren(make('div', m.apply ? 'Your program match' : 'What you’re working toward', 'dpa-question-kicker'), h, sub, list, next, make('p', FINE, 'pm-fine'));
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }
  window.DpaProgramMatch = { find, show };
})();
