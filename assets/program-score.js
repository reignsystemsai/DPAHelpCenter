// The last step of the homepage questions: their readiness score, and the money they may get right now.
// The DPA matrix answers live. Buyers see amounts, biggest first and three at most. Never a program name or a count.
(() => {
  const API = 'https://fklchtsxahepzfzgcqdp.supabase.co/rest/v1/rpc/dpa_my_funds', KEY = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
  const make = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const FINE = 'Programs change, sometimes daily, and money can run out. This is not an approval or a promise. A DPA specialist confirms what’s open and what you qualify for.';
  // The PREPHUB standard. The income mark is the same number as private.income_floor() in the database.
  const CREDIT = 640, INCOME_FLOOR = 70000, FHA_LIMIT = 541287;
  const SAVED = { 0: 0, '1-2500': 0, '2500-5000': 2500, '5000-10000': 5000, '10000-15000': 10000, '15000-20000': 15000, '20000-30000': 20000, '30000-50000': 30000, '50000+': 50000 };
  const saved = (d) => d.savings_range && Number.isFinite(d.savings_amount) ? d.savings_amount : SAVED[d.savings_range] ?? 0; // the amount from the slider; the ranges are from before it
  // The daily average for 30-year FHA loans, the same one PREPHUB and the Manager use. 7.02 is the last one we had.
  let rate = 7.02;
  fetch(API.replace('dpa_my_funds', 'home_rate'), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY }, body: '{}' }).then((r) => r.ok ? r.json() : null).then((d) => { const n = Number(d?.rate); if (n >= 2 && n <= 15) rate = n; }).catch(() => {});
  // That rate, 3.5% down, 1.75% upfront insurance financed, yearly mortgage insurance, taxes and home insurance. The same estimate as PREPHUB.
  const payment = (price) => { const loan = price * 0.965 * 1.0175, r = rate / 1200; return loan * r / (1 - (1 + r) ** -360) + price * (0.965 * 0.0055 + 0.011 + 0.015) / 12; };
  const days = (on) => Math.round((Date.parse(on) - Date.parse(new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }))) / 864e5);
  const long = (on) => new Date(on + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  const areas = (d) => [
    ['Work history', d.job_history_2yrs === true, 'Show your last 2 years of work.'],
    ['Income', Number(d.household_income) >= INCOME_FLOOR, 'Show $70,000 a year or more.'],
    ['Credit', Number(d.credit_score) >= CREDIT, 'Get your score to 640 or higher.'],
    ['Taxes', d.tax_returns_2yrs === true, 'File your last 2 years.'],
    ['Savings & fees', saved(d) >= Math.round(Number(d.home_price) * 0.01 + 1000), 'Have money set aside for your escrow deposit and other fees.']];
  // Each program's own debt limit from the matrix. FHA's 57% when the matrix has none. The same rule as Program Tracks.
  const FHA_DTI = 57, debtOf = (d) => Math.round(payment(Number(d.home_price)) / (d.household_income / 12) * 100), cap = (x) => Math.min(FHA_DTI, Number(x?.d) || FHA_DTI);
  const tooMuch = (x, d) => Number(x.a) > 0 && saved(d) > Number(x.a); // some cities turn down people with more than a set amount in savings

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
    const price = Number(d.home_price), have = saved(d), score = Number(d.credit_score), debt = debtOf(d);
    const need = (c, cash, x) => [score < c && 'credit', debt > cap(x) && 'income', d.job_history_2yrs !== true && 'work history', d.tax_returns_2yrs !== true && 'taxes', have < cash && 'savings'].filter(Boolean);
    if (score < 580) return [];
    const best = {}, all = (f?.fit || []).filter((x) => !tooMuch(x, d)).map((x) => ({ amt: Number(x.amt), d: x.d, name: 'Up to ' + money(x.amt), c: x.c, miss: need(x.c, x.need, x), note: x.two ? 'Two funds used together.' : x.low ? 'The money is limited, so it can run out.' : '' }))
      .sort((a, b) => b.amt - a.amt || a.miss.length - b.miss.length).filter((x) => !best[x.amt] && (best[x.amt] = true)); // one line for each amount, the easier one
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
    const m = { list, d, near: f?.near || [] }, near3 = Number(d.credit_score) < 580 && !ready ? { ok: [], no: [] } : closest(m);
    return { now: near3.ok.length, close: near3.no.length, cash: Math.max(0, ...near3.ok.filter((x) => !x.on && x.amt <= 50000).map((x) => x.amt)), count: list.length, apply: full && !!ready || statements, track: statements ? 'bank' : Number(d.credit_score) < 580 ? 'credit' : ready && !ready.amt ? 'fha' : '', list, ready, full, d, near: f?.near || [], county: f?.county, hero: f?.hero, funds: f };
  }

  // What they're ready for, and the 3 they're closest to with the reason. Amounts over $50,000 stay out. Never a program's name.
  const VIEW = { 'Savings & fees': 'savings', Credit: 'credit', 'Income & debt': 'income', 'Work history': 'income', Income: 'income', Taxes: 'taxes', Savings: 'savings', 'Bank statements': 'income' };
  function closest(m) {
    const d = m.d, score = Number(d.credit_score), price = Number(d.home_price), have = saved(d), debt = debtOf(d), fits = (x) => Math.floor(price * cap(x) / debt / 10000) * 10000;
    const why = (c, short, fha, x) => [
      score < c && ['Credit', `You have ${score}. You need ${c}, so you’re ${c - score} points away.`],
      debt > cap(x) && ['Income & debt', `Your house payment would be about ${debt}% of your income. The limit here is ${cap(x)}%, and that counts your other bills too.${fits(x) >= 50000 ? ` Homes around ${money(fits(x))} fit better.` : ''}`],
      d.job_history_2yrs !== true && ['Work history', 'Show 2 years of work.'],
      d.tax_returns_2yrs !== true && ['Taxes', 'File your last 2 years.'],
      short && ['Savings', fha ? `3.5% down on a ${money(price)} home is ${money(price * 0.035)}, plus fees. ${have ? `You have ${money(have)}.` : 'You told us $0.'}` : have ? `You have ${money(have)}. You need a little more for your escrow deposit and other fees.` : 'You told us $0. You need some money for your escrow deposit and other fees.']].filter(Boolean);
    const l = m.list.filter((x) => x.amt <= 50000).map((x) => ({ name: x.name, amt: x.amt, why: x.bank ? [['Bank statements', 'Add your last 12 months so we can verify your income.']] : why(x.miss.includes('credit') ? x.c || 580 : 0, x.miss.includes('savings'), !x.amt, x), fha: !x.amt && !x.bank, bank: x.bank, text: x.amt ? `You have ${money(have)} for your escrow deposit and other fees.` : x.note }));
    for (const x of m.near) {
      if (x.on || tooMuch(x, d)) continue; // not open yet means not shown
      if (!x.on && l.some((y) => y.amt === x.amt)) continue;
      const big = x.amt > 50000;
      l.push({ name: x.on ? `${x.co} County${big ? '' : ': up to ' + money(x.amt)}` : big ? `${x.co} County money` : 'Up to ' + money(x.amt), amt: x.amt, on: x.on, why: why(x.c, have < x.need, false, x), text: x.on ? `You’ll be ready the day it opens: ${long(x.on)}.` : (x.city ? `For homes in ${x.city}. ` : '') + 'How much depends on your income and the home.' });
    }
    return { ok: l.filter((x) => !x.why.length).sort((a, b) => !!a.on - !!b.on || b.amt - a.amt).slice(0, 3), no: l.filter((x) => x.why.length).sort((a, b) => a.why.length - b.why.length || b.amt - a.amt).slice(0, 3) };
  }
  const row = (title, text, tag) => { const li = make('li', '', 'ps-row ok'), box = make('div'); box.append(make('b', title), make('span', text)); li.append(make('i', '✓'), box, make('em', tag)); return li; };
  const tap = (title, text, act, cls) => { const b = make('button', '', 'ps-tap' + (cls || '')), box = make('div'); b.type = 'button'; box.append(make('b', title), make('span', text)); b.append(box, make('em', '→')); b.onclick = act; return b; };
  const ring = (n) => { const o = make('div', '', 'ps-o' + (n === 100 ? ' ok' : '')), c = make('div'); o.style.setProperty('--p', n + '%'); c.append(make('strong', n + '%'), make('small', 'ready')); o.append(c); return o; };

  function show(box, m, who, gaps, go) {
    if (!m) return false;
    const { d, ready } = m, a = areas(d), miss = a.filter((x) => !x[1]), { ok, no } = Number(d.credit_score) < 580 && !ready ? { ok: [], no: [] } : closest(m), total = 100 - miss.length * 20, parts = [];
    // 1. Their PREPHUB score, what to work on, and what 100% means
    const one = make('section', '', 'ps-two'), h = make('h2', miss.length ? `Your PREPHUB readiness score is ${total}%.` : 'Congratulations! You’re 100% ready.', 'big pm-h'); h.tabIndex = -1;
    one.append(h, make('p', !miss.length ? (m.apply ? 'You’re ready to get pre-approved with the lender. Start your application now.' : 'You’re ready to finalize your PREPHUB journey and get pre-approved with the lender. You told us. Now show us.') : `${miss.length === 1 ? 'This is the area' : `These are the ${miss.length} areas`} holding you back. Tap ${miss.length === 1 ? 'it' : 'one'} to start.`, 'sub'));
    if (m.apply || !miss.length) { const b = make('button', m.apply ? 'Start my application' : 'Finalize my preparation', 'dpa-final-btn'); b.type = 'button'; b.onclick = m.apply ? go.apply : () => go.open('overview'); one.append(b); }
    miss.forEach((x, i) => one.append(tap(x[0], x[2], () => go.open(VIEW[x[0]]), i || m.apply ? '' : ' first')));
    if (miss.length) {
      const bm = make('div', '', 'ps-bm'), u = make('ul'), by = Object.fromEntries(a.map((x) => [x[0], x[1]]));
      for (const [k, t] of [['Credit', '640 credit'], ['Income', '$70,000 a year'], ['Taxes', '2 years of tax returns'], ['Work history', '2 years of job history'], ['Savings & fees', 'Savings and fees set aside']]) { const li = make('li', '', by[k] ? 'y' : ''); li.append(make('i', by[k] ? '✓' : ''), make('span', t)); u.append(li); }
      bm.append(make('b', 'What 100% ready means'), make('p', 'You’re ready to finalize your PREPHUB journey and get pre-approved with the lender.'), u, make('p', 'This is PREPHUB’s benchmark. ' + (ok.length ? 'It doesn’t mean you’re not ready for other programs. You could be. Look below.' : no.length ? 'It doesn’t mean other programs are out of reach. Look below.' : 'Funds start at a 580 score, so credit comes first for you.'))); one.append(bm);
    }
    parts.push(one);
    // 2. What they're ready for now
    if (ok.length) {
      const two = make('section', '', 'ps-two'), cash = Math.max(0, ...ok.filter((x) => !x.on && x.amt <= 50000).map((x) => x.amt)), u = make('ul', '', 'ps-list'); for (const x of ok) u.append(row(x.name, x.text, 'Could be ready'));
      two.append(ring(100), make('h2', 'You could be 100% ready for other programs.', 'big pm-h'), make('p', cash ? `You could get up to ${money(cash)} toward your down payment / closing costs.` : ready?.bank ? 'You may qualify with 12 months of bank statements.' : 'You don’t have to wait.', 'sub'), u);
      const b = make('button', 'See my programs', 'dpa-final-btn'); b.type = 'button'; b.onclick = () => go.open('money'); if (!m.apply) two.append(b); parts.push(two);
    }
    // 3. What they're close to, and why
    if (no.length) {
      const three = make('section', '', 'ps-two'); three.append(make('h2', 'Programs you’re close to.', 'big pm-h'), make('p', 'Here’s what’s left for each one. Tap it to work on it.', 'sub'));
      for (const x of no) { const c = make('article', '', 'ps-near'), n = 100 - Math.min(4, x.why.length) * 20, top = make('div', '', 'ps-nh'), t = make('div'), o = make('div', n + '%', 'ps-mini'); o.style.setProperty('--p', n + '%'); t.append(make('b', x.name), make('span', (x.why.length === 1 ? '1 thing left' : x.why.length + ' things left') + (x.on ? `. Opens ${long(x.on)}` : ''))); top.append(o, t); c.append(top, ...x.why.map((w) => tap(w[0], w[1], () => go.open(VIEW[w[0]]))));
        const left = x.why.map((w) => w[0]), have = [['Savings', `Savings: you have ${money(saved(d))} for your ${x.fha ? '3.5% down and fees' : 'escrow deposit and other fees'}`], ['Credit', 'Credit score'], ['Income & debt', 'Income & debt'], ['Work history', '2 years of work'], ['Taxes', '2 years of taxes']].filter((y) => !left.includes(y[0]) && !(x.bank && y[0] === 'Taxes'));
        if (have.length) { const u = make('ul', '', 'ps-dn'); u.append(make('li', 'You already have', 't')); for (const y of have) u.append(make('li', y[1])); c.append(u); } three.append(c); }
      parts.push(three);
    }
    parts.push(make('p', FINE, 'pm-fine'));
    box.replaceChildren(...parts); box.hidden = false; h.focus({ preventScroll: true });
    (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }
  const style = make('style');
  style.textContent = '.ps-list{list-style:none;margin:18px 0 0;padding:0;display:grid;gap:10px;text-align:left}.ps-row{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:4px 12px;align-items:center;background:#fff;border-radius:18px;padding:14px 16px;box-shadow:0 8px 26px rgba(2,17,36,.08)}.ps-row i{width:28px;height:28px;border-radius:50%;background:#dfe8f8;color:#fff;display:grid;place-items:center;font-style:normal;font-weight:800}.ps-row.ok i{background:#17692f}.ps-row b{display:block;font-size:18px;color:#021124}.ps-row span{display:block;font-size:15px;color:#4a5774;line-height:1.4}.ps-row em{font-style:normal;font-weight:700;font-size:14px;background:#eef3fd;border-radius:99px;padding:6px 12px;color:#021124;white-space:nowrap}.ps-row.ok em{background:#dff2e4;color:#17692f}.ps-two{background:#021124;color:#fff;border-radius:26px;padding:clamp(22px,4vw,34px)}#homeBooking .ps-two h2,#homeBooking .ps-two .sub{color:#fff;margin-bottom:18px}.ps-o{--c:#D22630;width:150px;height:150px;border-radius:50%;display:grid;place-items:center;text-align:center;margin:0 auto 20px;background:radial-gradient(#021124 62%,transparent 63%),conic-gradient(var(--c) var(--p),#ffffff26 0)}.ps-o.ok{--c:#2f9e52}.ps-o strong{display:block;font-size:40px;line-height:1;letter-spacing:-.05em;color:#fff}.ps-o small{color:#c6d2ea;font-size:15px}.ps-two+.ps-two{margin-top:16px}#homeBooking .ps-two .dpa-final-btn{margin-top:18px!important}.ps-tap{width:100%;border:0;border-radius:18px;background:#fff;color:#021124;padding:14px 18px;margin-top:10px;text-align:left;display:flex;gap:12px;align-items:center;font:inherit;cursor:pointer;transition:transform .22s,box-shadow .22s}.ps-tap div{flex:1}.ps-tap b{display:block;font-size:20px;letter-spacing:-.02em}.ps-tap span{display:block;font-size:15px;line-height:1.4;color:#4a5774}.ps-tap em{font-style:normal;font-weight:700;font-size:22px}.ps-tap.first{background:#D22630;color:#fff}.ps-tap.first span{color:#fff}.ps-bm{background:#ffffff14;border-radius:18px;padding:16px 18px;margin-top:18px;text-align:left}.ps-bm>b{font-size:18px}.ps-bm ul{list-style:none;margin:10px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:8px 14px}.ps-bm li{display:flex;gap:10px;align-items:center;font-size:16px;color:#d5dff0}.ps-bm li i{flex:none;width:24px;height:24px;border-radius:50%;background:#ffffff26;display:grid;place-items:center;font-style:normal;font-size:14px;font-weight:800;color:#fff}.ps-bm .y i{background:#2f9e52}.ps-bm p{font-size:16px;line-height:1.45;color:#fff;margin:12px 0 0}.ps-near{background:#fff;color:#021124;border-radius:22px;padding:18px;margin-top:14px;text-align:left}.ps-near .ps-tap{background:#eef3fd}.ps-near .ps-tap b{color:#D22630;font-size:18px}.ps-nh{display:flex;gap:14px;align-items:center}.ps-nh b{display:block;font-size:20px;line-height:1.2}.ps-nh span{font-size:15px;color:#4a5774}.ps-dn{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:5px}.ps-dn li{font-size:15px;line-height:1.35;padding-left:22px;position:relative}.ps-dn li::before{content:"✓";position:absolute;left:0;color:#17692f;font-weight:900}.ps-dn .t{padding:0;font-weight:700;color:#4a5774}.ps-dn .t::before{content:none}.ps-mini{flex:none;width:64px;height:64px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:17px;background:radial-gradient(#fff 62%,transparent 63%),conic-gradient(#D22630 var(--p),#e1e9f7 0)}@media(hover:hover){.ps-tap:hover{transform:translateY(-3px);box-shadow:0 14px 30px rgba(0,0,0,.25)}}@media(hover:hover){#homeBooking .dpa-final-btn{transition:transform .22s,box-shadow .22s}#homeBooking .dpa-final-btn:hover{transform:translateY(-4px);box-shadow:0 18px 38px rgba(210,38,48,.32)}}@media(prefers-reduced-motion:reduce){#homeBooking .dpa-final-btn{transform:none!important;transition:none}}.ps-low{margin:14px 0 0;font-size:15px;color:#021124;text-align:left}#homeBooking>.dpa-final-btn{margin-top:22px}.ps-h{font-weight:800;font-size:19px;margin:24px 0 0;text-align:left;color:#021124}@media(max-width:520px){.ps-row{grid-template-columns:30px minmax(0,1fr)}.ps-row em{grid-column:2;justify-self:start}.ps-count{flex-direction:column;align-items:stretch;gap:12px;padding:20px}}';
  document.head.append(style);
  window.DpaProgramMatch = { find, show };
})();
