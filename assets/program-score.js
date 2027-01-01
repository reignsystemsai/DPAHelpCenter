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
    return { count: list.length, apply: full && !!ready || statements, track: statements ? 'bank' : Number(d.credit_score) < 580 ? 'credit' : ready && !ready.amt ? 'fha' : '', list, ready, full, d, near: f?.near || [], county: f?.county, hero: f?.hero };
  }

  // Their county, a date that's coming, money for Florida workers, and lender money. The cards move by themselves and stop on hover, touch or focus.
  // A county's top amount over $50,000 stays off the card, so nobody's hopes get too high.
  const cardName = (x) => x.k === 'work' ? 'Money for Florida workers' : x.k === 'lender' ? 'Lender money' : x.co + ' County';
  const cardTitle = (x) => x.on ? `${x.co} County money is on its way.` : x.k === 'county' && x.amt > 50000 ? `${x.co} County has money for buyers.` : `${cardName(x)}: up to ${money(x.amt)}.`;
  const cardText = (x, hero) => x.on ? `${x.amt > 50000 ? '' : `Up to ${money(x.amt)} for you. `}Expected to open ${long(x.on)}. This date can move, because it depends on state funds.` : x.k === 'work' ? `Any city in Florida.${hero ? ` Running low: at least $${Math.round(hero.left / 1e6)} million of $${Math.round(hero.all / 1e6)} million is left, as of ${long(hero.asof).replace(/, \d{4}$/, '')}.` : ' It can run out.'}` : x.k === 'lender' ? 'Any city in Florida. It comes from the lender, with your home loan.' : `${x.city ? `For homes in ${x.city}. ` : ''}${x.amt > 50000 ? 'How much depends on your income and the home. ' : ''}${x.low ? 'There may be a wait, and it can run out.' : 'They’re taking applications.'}`;
  function slider(d, l, go, hero) {
    const wrap = make('section', '', 'ps-cc'), track = make('div', '', 'ps-track'), dots = make('div', '', 'ps-dots'); wrap.setAttribute('aria-label', 'Money you could get');
    const people = Number(d.household_size) || 1; let at = 0, hold = 0;
    const mark = () => [...dots.children].forEach((b, i) => b.setAttribute('aria-current', i === at)), to = (i) => { at = (i + l.length) % l.length; track.scrollTo({ left: track.children[at].offsetLeft - track.children[0].offsetLeft, behavior: 'smooth' }); mark(); };
    l.forEach((x, i) => {
      const n = x.on ? days(x.on) : 0, miss = [Number(d.credit_score) < x.c && `Raise your score to ${x.c}`, payment(Number(d.home_price)) / (d.household_income / 12) > 0.57 && 'Work on your income and debt', d.job_history_2yrs !== true && 'Show 2 years of work', d.tax_returns_2yrs !== true && 'File your last 2 years of taxes', saved(d) < x.need && 'Add to your savings'].filter(Boolean);
      const c = make('article', '', 'ps-count'), big = make('div', '', 'ps-big'), t = make('div'); big.append(make('strong', x.on ? String(n) : x.low ? 'Limited' : 'Open', x.on ? '' : 'w'), make('small', x.on ? (n === 1 ? 'day' : 'days') : x.low ? 'money left' : 'now'));
      const facts = make('ul'); for (const [a, b] of [['Credit score', x.c + '+'], [`Income, ${people === 1 ? '1 person' : people + ' people'}`, x.lim ? 'Up to ' + money(x.lim) : 'No limit']]) { const li = make('li'); li.append(make('small', a), make('b', b)); facts.append(li); }
      const b = make('button', miss.length ? 'Get ready now' : 'Upload my documents', 'dpa-final-btn'); b.type = 'button'; b.onclick = () => go.open(!miss.length ? 'money' : /score/.test(miss[0]) ? 'credit' : /taxes/.test(miss[0]) ? 'taxes' : /savings/.test(miss[0]) ? 'savings' : 'income');
      t.append(make('b', cardTitle(x)), make('span', cardText(x, hero)), facts, make('p', miss.length ? 'What’s left: ' + miss.join('. ') + '.' : '✓ You’re ready now.'), b);
      c.append(big, t); track.append(c); const dot = make('button'); dot.type = 'button'; dot.setAttribute('aria-label', cardName(x)); dot.onclick = () => to(i); dots.append(dot);
    });
    wrap.append(track); if (l.length > 1) wrap.append(dots); mark();
    let w; track.addEventListener('scroll', () => { clearTimeout(w); w = setTimeout(() => { at = [...track.children].reduce((b, x, i) => Math.abs(x.offsetLeft - track.children[0].offsetLeft - track.scrollLeft) < Math.abs(track.children[b].offsetLeft - track.children[0].offsetLeft - track.scrollLeft) ? i : b, 0); mark(); }, 90); });
    wrap.addEventListener('pointerdown', () => { hold = Date.now() + 9000; });
    const calm = window.matchMedia?.('(prefers-reduced-motion:reduce)').matches, timer = l.length > 1 && !calm && setInterval(() => { if (!wrap.isConnected) return clearInterval(timer); const r = wrap.getBoundingClientRect(); if (Date.now() > hold && !document.hidden && !wrap.matches(':hover,:focus-within') && r.bottom > 0 && r.top < innerHeight) to(at + 1); }, 5200);
    return wrap;
  }

  // The 3 closest for this buyer: ready first, then the fewest things left. Amounts over $50,000 stay out.
  function closest(m) {
    const d = m.d, l = m.list.filter((x) => x.amt <= 50000).map((x) => ({ name: x.name, amt: x.amt, miss: x.miss, text: x.amt ? 'Toward your down payment / closing costs.' + (x.note ? ' ' + x.note : '') : x.note }));
    for (const x of m.near) {
      if (!x.on && l.some((y) => y.amt === x.amt)) continue;
      const big = x.amt > 50000, miss = [Number(d.credit_score) < x.c && 'credit', payment(Number(d.home_price)) / (d.household_income / 12) > 0.57 && 'income and debt', d.job_history_2yrs !== true && 'work history', d.tax_returns_2yrs !== true && 'taxes', saved(d) < x.need && 'savings'].filter(Boolean);
      l.push({ name: x.on ? `${x.co} County${big ? '' : ': up to ' + money(x.amt)}` : big ? `${x.co} County money` : 'Up to ' + money(x.amt), amt: x.amt, miss, on: x.on, text: x.on ? `Ready for the day it opens, ${long(x.on)}.` : (x.city ? `For homes in ${x.city}. ` : '') + 'How much depends on your income and the home.' });
    }
    return l.sort((a, b) => !a.miss.length * -1 + !b.miss.length * 1 || !!a.on - !!b.on || a.miss.length - b.miss.length || b.amt - a.amt).slice(0, 3);
  }
  const pct = (x) => 100 - Math.min(5, x.miss.length) * 20;
  const row = (title, text, tag, good) => { const li = make('li', '', 'ps-row' + (good ? ' ok' : '')); const box = make('div'); box.append(make('b', title), make('span', text)); li.append(make('i', good ? '✓' : ''), box, make('em', tag)); return li; };

  function show(box, m, who, gaps, go) {
    if (!m) return false;
    const { d, list, ready } = m, a = areas(d), left = a.filter((x) => !x[1]).length, close = [...list].sort((x, y) => x.miss.length - y.miss.length || y.amt - x.amt)[0];
    const top3 = closest(m), best = top3.length ? Math.max(...top3.map(pct)) : 0, okay = top3.filter((x) => !x.miss.length), nearly = top3.filter((x) => x.miss.length), cash = Math.max(0, ...okay.filter((x) => !x.on).map((x) => x.amt));
    const h = make('h2', ready?.bank ? 'You may qualify with 12 months of bank statements.' : top3.length ? `Your readiness score for other programs is ${best}%.` : Number(d.credit_score) < 580 ? 'Funds start at a 580 score.' : 'This isn’t a no.', 'big pm-h'); h.tabIndex = -1;
    const words = close ? close.miss.join(', ').replace(/, ([^,]*)$/, ' and $1') : '';
    const sub = make('p', okay.length ? (cash ? `You look ready for up to ${money(cash)}. ` : '') + (m.apply ? 'Start your application now.' : 'You don’t have to wait.') : m.apply ? 'Start your application now.' : close ? `You’re close. ${words[0].toUpperCase() + words.slice(1)} ${close.miss.length > 1 ? 'are' : 'is'} all that’s left. PREPHUB walks you through it.` : 'PREPHUB walks you through what to work on, one step at a time.', 'sub');
    const funds = make('div'); for (const [t, l] of [['You’re ready for', okay], ['You’re close to', nearly]]) if (l.length) { const u = make('ul', '', 'ps-list'); for (const x of l) u.append(row(x.name, x.miss.length ? 'Still needed: ' + x.miss.join(', ') + '.' + (x.on ? ` Opens ${long(x.on)}.` : '') : x.text, x.miss.length ? (x.miss.length === 1 ? '1 thing left' : x.miss.length + ' things left') : '100% ready', !x.miss.length)); funds.append(make('p', t, 'ps-g'), u); }
    const b = make('button', m.apply ? 'Start my application' : ready ? 'See my programs' : 'Work on my score', 'dpa-final-btn'); b.type = 'button'; b.onclick = m.apply ? go.apply : () => go.open(ready ? 'money' : 'income');
    const two = make('section', '', 'ps-two');
    if (top3.length) { const o = make('div', '', 'ps-o' + (best === 100 ? ' ok' : '')); o.style.setProperty('--p', best + '%'); const c = make('div'); c.append(make('strong', best + '%'), make('small', 'ready')); o.append(c); two.append(o); }
    two.append(h, sub, b); if (top3.length) two.append(funds);
    const parts = [two];
    const near = Number(d.credit_score) >= 580 ? m.near : [];
    if (near.length) parts.push(slider(d, near, go, m.hero));
    if (m.hero && !near.some((x) => x.k === 'work')) parts.push(make('p', `Money for your job is running low. At least $${Math.round(m.hero.left / 1e6)} million of $${Math.round(m.hero.all / 1e6)} million is left statewide, as of ${long(m.hero.asof).replace(/, \d{4}$/, '')}.`, 'ps-low'));
    const four = make('ul', '', 'ps-list'); for (const [t, ok, s] of a) four.append(row(t, ok ? 'You’re good here.' : s, ok ? '25%' : 'Work on this', ok));
    parts.push(make('p', left ? 'Get to 100%' : 'All 4 areas are done', 'ps-h'), four, make('p', FINE, 'pm-fine'));
    box.replaceChildren(...parts); box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }
  const style = make('style');
  style.textContent = '.ps-list{list-style:none;margin:18px 0 0;padding:0;display:grid;gap:10px;text-align:left}.ps-row{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:4px 12px;align-items:center;background:#fff;border-radius:18px;padding:14px 16px;box-shadow:0 8px 26px rgba(2,17,36,.08)}.ps-row i{width:28px;height:28px;border-radius:50%;background:#dfe8f8;color:#fff;display:grid;place-items:center;font-style:normal;font-weight:800}.ps-row.ok i{background:#17692f}.ps-row b{display:block;font-size:18px;color:#021124}.ps-row span{display:block;font-size:15px;color:#4a5774;line-height:1.4}.ps-row em{font-style:normal;font-weight:700;font-size:14px;background:#eef3fd;border-radius:99px;padding:6px 12px;color:#021124;white-space:nowrap}.ps-row.ok em{background:#dff2e4;color:#17692f}.ps-two{background:#021124;color:#fff;border-radius:26px;padding:clamp(22px,4vw,34px)}#homeBooking .ps-two h2,#homeBooking .ps-two .sub{color:#fff;margin-bottom:18px}.ps-o{--c:#D22630;width:150px;height:150px;border-radius:50%;display:grid;place-items:center;text-align:center;margin:0 auto 20px;background:radial-gradient(#021124 62%,transparent 63%),conic-gradient(var(--c) var(--p),#ffffff26 0)}.ps-o.ok{--c:#2f9e52}.ps-o strong{display:block;font-size:40px;line-height:1;letter-spacing:-.05em;color:#fff}.ps-o small{color:#c6d2ea;font-size:15px}.ps-g{font-weight:700;font-size:17px;color:#fff;margin:22px 0 -8px;text-align:left}.ps-cc{margin-top:16px}.ps-track{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;position:relative;border-radius:22px}.ps-track::-webkit-scrollbar{display:none}.ps-count{flex:0 0 100%;box-sizing:border-box;scroll-snap-align:start;display:flex;gap:22px;align-items:center;text-align:left;background:#021124;color:#fff;padding:24px;border-radius:22px}.ps-big{text-align:center;min-width:96px}.ps-big strong{display:block;font-size:66px;line-height:1;letter-spacing:-.05em;color:#fff}.ps-big strong.w{font-size:28px;letter-spacing:-.03em}.ps-big small{color:#aebbd6;font-size:15px}.ps-count>div>b{display:block;font-size:21px;line-height:1.2;color:#fff}.ps-count span{display:block;font-size:15px;line-height:1.45;color:#d5dff0;margin-top:5px}.ps-count ul{list-style:none;margin:14px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px}.ps-count li{background:rgba(255,255,255,.1);border-radius:13px;padding:8px 13px}.ps-count li small{display:block;color:#aebbd6;font-size:12px}.ps-count li b{font-size:16px;color:#fff}.ps-count p{margin:12px 0;font-size:16px;color:#fff}.ps-dots{display:flex;justify-content:center;gap:2px;margin-top:8px}.ps-dots button{border:0;background:none;width:32px;height:32px;display:grid;place-items:center;padding:0;cursor:pointer}.ps-dots button::before{content:"";width:10px;height:10px;border-radius:99px;background:#b9c7e2;transition:.3s}.ps-dots [aria-current=true]::before{width:26px;background:#D22630}@media(hover:hover){#homeBooking .dpa-final-btn{transition:transform .22s,box-shadow .22s}#homeBooking .dpa-final-btn:hover{transform:translateY(-4px);box-shadow:0 18px 38px rgba(210,38,48,.32)}}@media(prefers-reduced-motion:reduce){#homeBooking .dpa-final-btn{transform:none!important;transition:none}}.ps-low{margin:14px 0 0;font-size:15px;color:#021124;text-align:left}#homeBooking>.dpa-final-btn{margin-top:22px}.ps-h{font-weight:800;font-size:19px;margin:24px 0 0;text-align:left;color:#021124}@media(max-width:520px){.ps-row{grid-template-columns:30px minmax(0,1fr)}.ps-row em{grid-column:2;justify-self:start}.ps-count{flex-direction:column;align-items:stretch;gap:12px;padding:20px}}';
  document.head.append(style);
  window.DpaProgramMatch = { find, show };
})();
