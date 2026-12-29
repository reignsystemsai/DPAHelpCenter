// The last step of the homepage questions: how many programs a buyer may qualify for, and what to do next.
// Buyers see how many and how much. They never see program names here; their DPA specialist goes over those.
(() => {
  const URL_ = 'https://fklchtsxahepzfzgcqdp.supabase.co/rest/v1/rpc/dpa_match_buyer', KEY = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
  const make = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const FINE = 'This is not an approval. Programs are subject to availability, change, lender qualification and real estate contract negotiations.';
  const EXAMPLE = 'This is a bare minimum example. Your numbers will vary based on your lender’s approval and your real estate contract negotiations.';
  const WHERE = { local: 'Local program', state: 'Statewide program', national: 'Lender program' };
  const city = (c) => String(c || '').trim().toLowerCase().replace(/,?\s*(fl|florida|ga|georgia)$/, '').replace(/(^|[\s-])\S/g, (x) => x.toUpperCase());

  // FHA takes 580 and up with 3.5% down. They need $5,000 or more saved, and the loan has to fit the 2026 base FHA limit.
  const FHA_DOWN = 0.035, FHA_LIMIT = 541287, FHA_SAVED = ['5000-10000', '10000-15000', '15000-20000', '20000-30000', '30000-50000', '50000+'];
  // 1099 without two filed tax returns: 12 months of bank statements can stand in. 660 and up, 10% down, loans from $100,000.
  const BANK_DOWN = 0.1, BANK_SCORE = 660, BANK_LOAN = 100000;
  // Homes up to 4.5 times their income, rounded down to a price on the slider. Same rule as the Manager.
  // Under this household income, PREPHUB comes before an application. Same number as private.income_floor() in the database.
  const INCOME_FLOOR = 70000, earns = (d) => Number(d.household_income) >= INCOME_FLOOR;
  const TIMES = 4.5, fits = (income) => Math.floor(income * TIMES / 10000) * 10000;
  const tooHigh = (d) => Number(d.home_price) > d.household_income * TIMES;
  const papers = (d) => d.job_history_2yrs === true && d.tax_returns_2yrs === true;
  function fha(d) {
    const price = Number(d.home_price);
    return earns(d) && papers(d) && FHA_SAVED.includes(d.savings_range) && price * (1 - FHA_DOWN) <= FHA_LIMIT && price <= d.household_income * 4.5;
  }

  const noTaxes = (d) => d.pay_type === '1099' && d.job_history_2yrs === true && d.tax_returns_2yrs !== true;
  function bank(d) {
    const price = Number(d.home_price), who = { saved: d.savings_range, price };
    return earns(d) && noTaxes(d) && d.credit_score >= BANK_SCORE && price * (1 - BANK_DOWN) >= BANK_LOAN && price <= d.household_income * 4.5 && !!SAID[who.saved] && !isShort(who, BANK_DOWN);
  }

  /** No matches: change one answer at a time and see which one was in the way. */
  async function why(d) {
    const price = Number(d.home_price), tries = [];
    if (d.credit_score < 640) tries.push(['credit', { credit_score: 640 }]);
    for (const p of [550000, 500000, 450000, 400000, 350000, 300000, 250000, 200000]) if (p < price) tries.push(['price', { home_price: p }, p]);
    if (d.household_income > 80000) tries.push(['income', { household_income: 80000 }]);
    const found = await Promise.all(tries.map(([, change]) => ask({ ...d, ...change }))), out = [];
    tries.forEach(([k, , p], i) => { if (found[i]?.count && !out.some((o) => o.k === k)) out.push({ k, p }); });
    return out;
  }

  /** 580 to 599: an FHA loan now with $5,000 or more saved, or what 600 opens. Everyone else: the program match. */
  async function find(d) {
    if (bank(d)) return { count: 1, programs: [], apply: true, track: 'bank', price: Number(d.home_price) };
    const m = await match(d);
    if (!m) return m;
    if (!earns(d)) m.apply = false;
    Object.assign(m, { score: d.credit_score, price: Number(d.home_price), statements: noTaxes(d) });
    if (!m.count) m.why = await why(d);
    m.income = d.household_income; m.high = tooHigh(d) ? fits(d.household_income) : 0;
    // Everything else fits but the price: match again at a price that fits, and let them move to it with one tap.
    if (m.apply && !m.track && m.high) { const at = await ask({ ...d, home_price: m.high }); if (at?.count && at.apply) Object.assign(m, { apply: false, track: 'price', at: { ...at, score: m.score, price: m.high } }); }
    return m;
  }

  async function match(d) {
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

  /** 580 to 599 with $5,000 or more saved. FHA: 3.5% down, appraisal and inspection are theirs to bring. Closing costs of 3.5% to 4% may be covered by the seller. */
  function loan(box, m, who, go) {
    m.short = isShort(who, FHA_DOWN);
    const near = !m.short && gap(who, FHA_DOWN) > 0;
    const first = city(who.name), P = Number(m.price), down = P * FHA_DOWN;
    const h = make('h2', m.short ? `${first ? first + ', you' : 'You'} may qualify for an FHA home loan. The one thing that could hold you back is your savings.` : `${first ? first + ', you' : 'You'} may qualify for an FHA home loan now.`, 'big pm-h'); h.tabIndex = -1;
    const sub = make('p', `${m.short ? `You told us you have ${told(who)} saved. ` : ''}FHA loans start at 3.5% down. On a ${money(P)} home, that’s ${money(down)}, plus about $1,000 for your appraisal and inspection. Plan for at least ${money(down + 1000)}.${near ? ' Heads up: ' + more(who, FHA_DOWN).replace(/^You/, 'you') : ''}`, 'sub');
    const note = make('p', `Closing costs could be another ${money(P * 0.035)} to ${money(P * 0.04)}. The seller may cover them, depending on how your contract is negotiated. Your down payment may be a gift. You won’t get it back at closing, because it goes toward your home.`, 'pm-save');
    const next = make('div', '', 'pm-next'), b = make('button', m.short ? 'See Savings & Fees' : 'Finish my application', 'dpa-final-btn'); b.type = 'button'; b.onclick = m.short ? go.savings : go.apply;
    if (!m.short) next.append(make('p', 'A DPA specialist will be in contact with you shortly. You don’t have to wait. Finish your application now.'));
    next.append(b);
    box.replaceChildren(make('div', 'Your match', 'dpa-question-kicker'), h, sub, note, make('p', EXAMPLE, 'pm-eg'), next,
      make('p', FINE, 'pm-fine'));
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  /** 1099, tax returns not filed: 12 months of bank statements instead, for buyers with the credit and the down payment. */
  function statements(box, m, who, go) {
    m.short = false;
    const first = city(who.name), P = Number(m.price), down = P * BANK_DOWN, near = gap(who, BANK_DOWN) > 0;
    const h = make('h2', `${first ? first + ', you' : 'You'} may qualify for a home loan using 12 months of bank statements.`, 'big pm-h'); h.tabIndex = -1;
    const next = make('div', '', 'pm-next'), b = make('button', 'Finish my application', 'dpa-final-btn'); b.type = 'button'; b.onclick = go.apply;
    next.append(make('p', 'A DPA specialist will be in contact with you shortly. You don’t have to wait. Finish your application now.'), b);
    box.replaceChildren(make('div', 'Your match', 'dpa-question-kicker'), h,
      make('p', `You’re 1099 and don’t have your last two tax returns filed. Your bank statements can show your income instead. This loan starts at 10% down. On a ${money(P)} home, that’s ${money(down)}, plus about $1,000 for your appraisal and inspection. Plan for at least ${money(down + 1000)}.${near ? ' Heads up: ' + more(who, BANK_DOWN).replace(/^You/, 'you') : ''}`, 'sub'),
      make('p', 'You’ll also need closing costs and about six months of house payments in savings. This loan is separate from down payment assistance.', 'pm-save'),
      make('p', EXAMPLE, 'pm-eg'), next,
      make('p', FINE, 'pm-fine'));
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  // What is in the way, in plain words, and what to do about it.
  function reasons(m, gaps) {
    const rows = [], row = (t, s) => rows.push([t, s]);
    if (gaps.includes('credit')) row(`Your credit score is ${m.score}.`, 'Down payment assistance starts at 600. Step 1 in PREPHUB helps you raise it.');
    if (gaps.includes('dti')) row('Your household income is under $70,000.', 'If someone is buying with you, add their income in Step 2 of PREPHUB. All steady income counts, including Social Security, disability and child support.');
    if (gaps.includes('job')) row('You’ve been in and out of work.', 'Lenders look for two years of work history. Step 3 in PREPHUB helps you build it.');
    if (gaps.includes('taxes')) row('You don’t have your last two tax returns filed.', m.statements ? `Step 4 in PREPHUB helps you file. Since you’re 1099, 12 months of bank statements could work instead. That takes a ${BANK_SCORE} credit score and at least 10% down, about ${money(m.price * BANK_DOWN)} on a ${money(m.price)} home.` : 'Lenders ask for both. Step 4 in PREPHUB helps you file.');
    if (m.high) row(`Your home price is ${money(m.price)}.`, `That’s high for a ${money(m.income)} income. Homes up to about ${money(m.high)} are a better fit.`);
    for (const w of m.why || []) {
      if (w.k === 'credit' && !gaps.includes('credit')) row(`Your credit score is ${m.score}.`, 'The programs in your area start at 640. Step 1 in PREPHUB helps you raise it.');
      if (w.k === 'price' && !m.high) row(`Your home price is ${money(m.price)}.`, `That’s over the limit for the programs we have in your area. Around ${money(w.p)} or less could open up a match.`);
      if (w.k === 'income') row('Your income is over the limit.', 'The programs we have in your area are for lower incomes. Programs change, and we’ll keep looking.');
    }
    if (!rows.length) row('Nothing we have right now fits your area, home price and income together.', 'Programs change, and we’ll keep looking.');
    const list = make('ul', '', 'pm-why');
    for (const [t, s] of rows) { const li = make('li'); li.append(make('b', t), make('span', s)); list.append(li); }
    return list;
  }

  // Deposit at 1% to 2% of the price, plus a $600 appraisal and a $400 inspection. The same numbers as Savings & Fees in PREPHUB.
  const upfront = (price) => `${money(price * 0.01 + 1000)} to ${money(price * 0.02 + 1000)}`;
  const NEED = 'Even with down payment assistance, you’ll need money for your escrow deposit, your appraisal and your inspection.';

  // What they told us, and the most that answer could mean. Short means even the most isn't enough for the least they'd need.
  const SAID = { 0: ['$0', 0], '2500-5000': ['$2,500 to $5,000', 5000], '5000-10000': ['$5,000 to $10,000', 10000], '10000-15000': ['$10,000 to $15,000', 15000], '15000-20000': ['$15,000 to $20,000', 20000], '20000-30000': ['$20,000 to $30,000', 30000], '30000-50000': ['$30,000 to $50,000', 50000], '50000+': ['more than $50,000', Infinity] };
  const gap = (who, down = 0.01) => { const s = SAID[who.saved]; return s ? Math.max(0, Number(who.price) * down + 1000 - s[1]) : 0; };
  // $0, or $5,000 or more away: savings comes first. Closer than that: a heads up, and they keep moving.
  const isShort = (who, down) => gap(who, down) > 0 && (who.saved === '0' || who.saved === 0 || gap(who, down) >= 5000);
  const more = (who, down) => `You told us you have ${told(who)} saved, so you may need at least ${money(gap(who, down))} more.`;
  const told = (who) => SAID[who.saved][0];

  /** Everything else lines up, but what they have saved won't cover the upfront costs on the home price they picked. */
  function noSavings(box, m, who, go) {
    const first = city(who.name), place = city(who.city), h = make('h2', `${first ? first + ', you' : 'You'}’re 100% ready to be matched. The one thing that could hold you back is your savings.`, 'big pm-h'); h.tabIndex = -1;
    const next = make('div', '', 'pm-next'), b = make('button', 'See Savings & Fees', 'dpa-final-btn'); b.type = 'button'; b.onclick = go.savings; next.append(b);
    const list = make('ul', '', 'pm-list');
    for (const p of m.programs.slice(0, 10)) { const li = make('li'); li.append(make('span', WHERE[p.where] || 'Program'), make('b', p.amount ? 'Up to ' + money(p.amount) : 'Amount varies')); list.append(li); }
    box.replaceChildren(make('div', 'Your program match', 'dpa-question-kicker'), h, make('p', `You told us you have ${told(who)} saved. ${NEED} On a ${money(who.price)} home, plan for about ${upfront(who.price)}.`, 'sub'), make('p', EXAMPLE, 'pm-eg'), make('p', 'That money may be a gift. And depending on how your contract is negotiated, you could get all, some or none of it back at closing.', 'pm-save'), next,
      make('p', `You may qualify for ${m.count} program${m.count === 1 ? '' : 's'}${place ? ' in ' + place : ''}:`, 'pm-may'), list, make('p', FINE, 'pm-fine'));
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  /** Everything lines up except the price. One tap moves them to a price that fits, and they keep going. */
  function lower(box, m, who, gaps, go) {
    const first = city(who.name), h = make('h2', `${first ? first + ', you' : 'You'}’re 100% ready to be matched. The one thing in your way is the home price.`, 'big pm-h'); h.tabIndex = -1;
    const next = make('div', '', 'pm-next'), b = make('button', `See my match at ${money(m.high)}`, 'dpa-final-btn'); b.type = 'button';
    b.onclick = () => { b.disabled = true; go.price(m.high, m.at); show(box, m.at, { ...who, price: m.high }, gaps, go); };
    next.append(b);
    box.replaceChildren(make('div', 'Your program match', 'dpa-question-kicker'), h, make('p', `You picked a ${money(m.price)} home. On a ${money(m.income)} income, homes up to about ${money(m.high)} are a better fit.`, 'sub'),
      make('p', 'This is an estimate. Your lender sets the final number, based on your income, your debts and your interest rate.', 'pm-eg'), next);
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  /** Nothing fits right now. Say so plainly. */
  function none(box, m, gaps, go) {
    const h = make('h2', 'Based on the information you shared, there are currently no matches.', 'big pm-h'); h.tabIndex = -1;
    const next = make('div', '', 'pm-next'), b = make('button', 'Finish PREPHUB', 'dpa-final-btn'); b.type = 'button'; b.onclick = go.prephub; next.append(b);
    box.replaceChildren(make('div', 'Your program match', 'dpa-question-kicker'), h, make('p', 'Here’s why, and what you can do about it.', 'sub'), reasons(m, gaps), next);
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  /** m: {count, programs:[{amount, where}], apply}. go: {apply(), prephub()}. gaps: what is still open. */
  function show(box, m, who, gaps, go) {
    if (!m) return false; // the check did not run: never tell a buyer there are no matches
    if (!m.count) return none(box, m, gaps, go);
    if (m.track === 'bank') return statements(box, m, who, go);
    if (m.track === 'fha') return loan(box, m, who, go);
    if (m.track === 'price') return lower(box, m, who, gaps, go);
    m.short = isShort(who);
    const near = !m.short && gap(who) > 0;
    if (m.apply && m.short) return noSavings(box, m, who, go);
    const close = m.track === 'close', place = city(who.city), n = m.count + (m.count === 1 ? ' program' : ' programs'), first = city(who.name);
    const h = make('h2', m.apply ? `${first ? first + ', you' : 'You'} may qualify for ${n}${place ? ' in ' + place : ''}.` : close ? 'You’re close. Getting to 600 could open up down payment assistance.' : `Getting ready could open up ${n}${place ? ' in ' + place : ''}.`, 'big pm-h');
    h.tabIndex = -1;
    const list = make('ul', '', 'pm-list');
    for (const p of m.programs.slice(0, 10)) {
      const li = make('li'); li.append(make('span', WHERE[p.where] || 'Program'), make('b', p.amount ? 'Up to ' + money(p.amount) : 'Amount varies')); list.append(li);
    }
    const sub = make('p', m.apply ? 'Based on what you told us, here’s how much each one may offer toward your down payment / closing costs.' : close ? `At a 600 credit score, you may qualify for ${n}${place ? ' in ' + place : ''}. Here’s how much each one may offer.` : 'Here’s what’s in the way right now, and what you can do about it.', 'sub');
    const next = make('div', '', 'pm-next'), b = make('button', m.apply ? 'Finish my application' : 'Finish PREPHUB', 'dpa-final-btn'); b.type = 'button'; b.onclick = m.apply ? go.apply : go.prephub;
    next.append(make('p', m.apply ? 'A DPA specialist will be in contact with you shortly. You don’t have to wait. Finish your application now.' : 'Finish your steps in PREPHUB, and a DPA specialist will help you get to the application.'), b);
    box.replaceChildren(make('div', m.apply ? 'Your program match' : 'What you’re working toward', 'dpa-question-kicker'), h, sub, ...(m.apply || close ? [list] : [reasons(m, gaps), make('p', 'When you’re ready, here’s how much each one may offer:', 'pm-may'), list]), ...(m.short || near ? [make('p', `${near ? 'Heads up on savings. ' + more(who) : `You also told us you have ${told(who)} saved.`} ${NEED} On a ${money(who.price)} home, plan for about ${upfront(who.price)}. It may be a gift.`, 'pm-save'), make('p', EXAMPLE, 'pm-eg')] : []), next, make('p', FINE, 'pm-fine'));
    box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }
  window.DpaProgramMatch = { find, show };
})();
