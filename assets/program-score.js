// The last step of the homepage questions: their readiness score, and the money they may get right now.
// The DPA matrix answers live. Buyers see amounts, biggest first and three at most. Never a program name or a count.
(() => {
  const API = 'https://fklchtsxahepzfzgcqdp.supabase.co/rest/v1/rpc/dpa_my_funds', KEY = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
  const make = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const FINE = 'This is not an approval. Programs are subject to availability, change, lender qualification and real estate contract negotiations.';
  // The PREPHUB standard. The income mark is the same number as private.income_floor() in the database.
  const CREDIT = 640, INCOME_FLOOR = 70000, FHA_LIMIT = 541287;
  const SAVED = { 0: 0, '2500-5000': 2500, '5000-10000': 5000, '10000-15000': 10000, '15000-20000': 15000, '20000-30000': 20000, '30000-50000': 30000, '50000+': 50000 };
  const saved = (d) => SAVED[d.savings_range] ?? 0;
  // 7.25%, 3.5% down, 1.75% upfront insurance financed, yearly mortgage insurance, taxes and home insurance. The same estimate as PREPHUB.
  const payment = (price) => { const loan = price * 0.965 * 1.0175, r = 0.0725 / 12; return loan * r / (1 - (1 + r) ** -360) + price * (0.965 * 0.0055 + 0.011 + 0.015) / 12; };
  const days = (on) => Math.round((Date.parse(on) - Date.parse(new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }))) / 864e5);
  const long = (on) => new Date(on + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  const areas = (d) => [
    ['Work history', d.job_history_2yrs === true, 'Show your last 2 years of work.'],
    ['Income', Number(d.household_income) >= INCOME_FLOOR, 'Show $70,000 a year or more.'],
    ['Credit', Number(d.credit_score) >= CREDIT, 'Get your score to 640 or higher.'],
    ['Taxes', d.tax_returns_2yrs === true, 'File your last 2 years.']];

  async function ask(d) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 8000);
    try {
      const r = await fetch(API, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY },
        body: JSON.stringify({ p_state: d.state, p_zip: d.zip, p_city: d.city, p_household: d.household_size || 1, p_income: d.household_income, p_price: d.home_price, p_score: d.credit_score, p_job: d.hometown_job === true }) });
      return r.ok ? await r.json() : null;
    } catch { return null; } finally { clearTimeout(timer); }
  }

  // 1099 without two filed tax returns: 12 months of bank statements can stand in. 660 and up, 10% down, loans from $100,000.
  const bank = (d) => { const P = Number(d.home_price); return d.pay_type === '1099' && d.job_history_2yrs === true && d.tax_returns_2yrs !== true && Number(d.household_income) >= INCOME_FLOOR && d.credit_score >= 660 && P * 0.9 >= 100000 && P <= d.household_income * 4.5 && saved(d) >= P * 0.1 + 1000; };
  // What each amount still needs from them.
  function options(d, f) {
    const price = Number(d.home_price), have = saved(d), score = Number(d.credit_score), high = payment(price) / (d.household_income / 12) > 0.57;
    const need = (c, cash) => [score < c && 'credit', high && 'income', d.job_history_2yrs !== true && 'work history', d.tax_returns_2yrs !== true && 'taxes', have < cash && 'savings'].filter(Boolean);
    if (score < 580) return [];
    const all = (f?.fit || []).map((x) => ({ amt: Number(x.amt), name: 'Up to ' + money(x.amt), miss: need(x.c, x.need), note: x.two ? 'Two funds used together.' : x.low ? 'The money is limited, so it can run out.' : '' })).sort((a, b) => b.amt - a.amt);
    const top = all.slice(0, 3), ok = all.find((x) => !x.miss.length);
    if (ok && !top.includes(ok)) top[2] = ok; // never only things they can't have yet
    if (price * 0.965 <= Number(f?.fha_limit || FHA_LIMIT) && (top.length < 3 || score < 600)) {
      const fha = { amt: 0, name: 'FHA home loan', miss: need(580, price * 0.035 + 1000), note: '3.5% down.' };
      if (top.length < 3) top.push(fha); else top[2] = fha;
    }
    return top;
  }

  async function find(d) {
    const f = await ask(d), list = options(d, f), statements = bank(d); if (statements) { list.unshift({ amt: 0, name: 'Home loan with bank statements', miss: [], note: '12 months of statements show your 1099 income. 10% down.', bank: true }); list.length = Math.min(3, list.length); }
    const ready = list.find((x) => !x.miss.length), full = areas(d).every((a) => a[1]);
    // apply and track drive the follow-up emails. The application opens at 100% with money they are ready for.
    return { count: list.length, apply: full && !!ready || statements, track: statements ? 'bank' : Number(d.credit_score) < 580 ? 'credit' : ready && !ready.amt ? 'fha' : '', list, ready, full, d, soon: (f?.soon || [])[0], hero: f?.hero };
  }

  const row = (title, text, tag, good) => { const li = make('li', '', 'ps-row' + (good ? ' ok' : '')); const box = make('div'); box.append(make('b', title), make('span', text)); li.append(make('i', good ? '✓' : ''), box, make('em', tag)); return li; };

  function show(box, m, who, gaps, go) {
    if (!m) return false;
    const { d, list, ready } = m, a = areas(d), left = a.filter((x) => !x[1]).length, near = [...list].sort((x, y) => x.miss.length - y.miss.length || y.amt - x.amt)[0];
    const h = make('h2', ready ? (ready.amt ? `You look ready for up to ${money(ready.amt)}.` : ready.bank ? 'You may qualify with 12 months of bank statements.' : 'You look ready for an FHA home loan.') : near ? (near.amt ? `You could get up to ${money(near.amt)}.` : 'You could get an FHA home loan.') : Number(d.credit_score) < 580 ? 'Funds start at a 580 score.' : 'This isn’t a no.', 'big pm-h'); h.tabIndex = -1;
    const words = near ? near.miss.join(', ').replace(/, ([^,]*)$/, ' and $1') : '';
    const sub = make('p', ready ? (m.apply ? 'Start your application now.' : 'You don’t have to wait for 100%. Show us your documents and go after it now.') : near ? `${words[0].toUpperCase() + words.slice(1)} ${near.miss.length > 1 ? 'are' : 'is'} all that’s left. PREPHUB walks you through it.` : 'PREPHUB walks you through what to work on, one step at a time.', 'sub');
    const funds = make('ul', '', 'ps-list'); for (const x of list) funds.append(row(x.name, x.miss.length ? 'Still needed: ' + x.miss.join(', ') + '.' : x.amt ? 'Toward your down payment / closing costs. ' + x.note : x.note, x.miss.length ? (x.miss.length === 1 ? '1 thing left' : x.miss.length + ' things left') : '100% ready', !x.miss.length));
    const b = make('button', m.apply ? 'Start my application' : ready ? 'See my money' : 'See how much home I can afford', 'dpa-final-btn'); b.type = 'button'; b.onclick = m.apply ? go.apply : () => go.open(ready ? 'money' : 'income');
    const parts = [make('div', 'Your money', 'dpa-question-kicker'), h, sub, b]; if (list.length) parts.push(funds);
    if (m.soon && Number(d.credit_score) >= 580) {
      const n = days(m.soon.on), cd = make('div', '', 'ps-count'), t = make('div'); cd.append(Object.assign(make('strong', String(n)), { ariaHidden: 'true' }));
      t.append(make('b', `${n} day${n === 1 ? '' : 's'}. ${m.soon.co} County money is on its way.`), make('span', `Up to ${money(m.soon.amt)} for you. Expected to open ${long(m.soon.on)}.${Number(d.credit_score) < m.soon.c ? ` You’ll need a ${m.soon.c} score.` : ''} Get ready in PREPHUB now. This date can move, because it depends on state funds.`)); cd.append(t); parts.push(cd);
    }
    if (m.hero) parts.push(make('p', `Money for your job is running low. At least $${Math.round(m.hero.left / 1e6)} million of $${Math.round(m.hero.all / 1e6)} million is left statewide, as of ${long(m.hero.asof).replace(/, \d{4}$/, '')}.`, 'ps-low'));
    const four = make('ul', '', 'ps-list'); for (const [t, ok, s] of a) four.append(row(t, ok ? 'You’re good here.' : s, ok ? '25%' : 'Work on this', ok));
    parts.push(make('p', left ? 'Get to 100%' : 'All 4 areas are done', 'ps-h'), four, make('p', FINE, 'pm-fine'));
    box.replaceChildren(...parts); box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }
  const style = make('style');
  style.textContent = '.ps-list{list-style:none;margin:18px 0 0;padding:0;display:grid;gap:10px;text-align:left}.ps-row{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:4px 12px;align-items:center;background:#fff;border-radius:18px;padding:14px 16px;box-shadow:0 8px 26px rgba(2,17,36,.08)}.ps-row i{width:28px;height:28px;border-radius:50%;background:#dfe8f8;color:#fff;display:grid;place-items:center;font-style:normal;font-weight:800}.ps-row.ok i{background:#17692f}.ps-row b{display:block;font-size:18px;color:#021124}.ps-row span{display:block;font-size:15px;color:#4a5774;line-height:1.4}.ps-row em{font-style:normal;font-weight:700;font-size:14px;background:#eef3fd;border-radius:99px;padding:6px 12px;color:#021124;white-space:nowrap}.ps-row.ok em{background:#dff2e4;color:#17692f}.ps-count{display:flex;gap:18px;align-items:center;text-align:left;background:#021124;color:#fff;border-radius:20px;padding:18px 20px;margin-top:14px}.ps-count strong{font-size:58px;line-height:1;letter-spacing:-.05em;color:#fff}.ps-count b{display:block;font-size:18px;color:#fff}.ps-count span{font-size:15px;line-height:1.45;color:#d5dff0}.ps-low{margin:14px 0 0;font-size:15px;color:#021124;text-align:left}#homeBooking>.dpa-final-btn{margin-top:22px}.ps-h{font-weight:800;font-size:19px;margin:24px 0 0;text-align:left;color:#021124}@media(max-width:520px){.ps-row{grid-template-columns:30px minmax(0,1fr)}.ps-row em{grid-column:2;justify-self:start}.ps-count{align-items:flex-start}}';
  document.head.append(style);
  window.DpaProgramMatch = { find, show };
})();
