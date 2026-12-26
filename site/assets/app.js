// FT Homebuyers. The public sees the DPA check. Homes and showings appear only when the server says they're open, or in the private preview.
(() => {
  const DB = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/', KEY = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk', DPA = 'https://www.dpahelpcenter.com';
  const $ = (s, r = document) => r.querySelector(s), view = $('#view');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const money = (n) => '$' + Math.round(n).toLocaleString('en-US'), k = (n) => '$' + (Math.floor(n / 100) / 10).toString().replace(/\.0$/, '') + 'K';
  const help = (p) => Math.min(35000, Math.max(10000, p * 0.05)); // 5% of the loan, $10,000 to $35,000
  const store = { get: (n) => { try { return localStorage.getItem(n) || ''; } catch { return ''; } }, set: (n, v) => { try { v ? localStorage.setItem(n, v) : localStorage.removeItem(n); } catch {} } };
  const LOCK = '<svg aria-hidden="true" width="14" height="16" viewBox="0 0 14 16"><rect x="1" y="7" width="12" height="8" rx="1.5" fill="currentColor"/><path d="M4 7V4.5a3 3 0 0 1 6 0V7" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  const ART = '<svg class="art" role="img" aria-label="Drawing of a street of homes" viewBox="0 0 1160 300" preserveAspectRatio="xMidYMax slice"><rect width="1160" height="300" fill="#DCE7F6"/><circle cx="960" cy="70" r="34" fill="#fff"/><path d="M0 200C240 160 420 210 640 180s380-20 520-10v130H0Z" fill="#C3D5EC"/><path d="M90 268V160h190v108Z" fill="#fff"/><path d="M66 164 185 84l119 80Z" fill="#021124"/><path d="M164 200h42v68h-42z" fill="#D22630"/><path d="M382 268V110h180v158Z" fill="#021124"/><path d="M368 96h208v18H368z" fill="#D22630"/><g fill="#F2DDA0"><path d="M404 138h42v36h-42zM498 138h42v36h-42zM498 196h42v36h-42z"/></g><path d="M404 200h42v68h-42z" fill="#fff"/><path d="M668 268V168h210v100Z" fill="#fff"/><path d="M642 172 773 92l131 80Z" fill="#33466B"/><path d="M812 200h40v68h-40z" fill="#021124"/><g fill="#B9CBE6"><path d="M694 194h46v36h-46zM752 194h40v36h-40zM112 186h38v32h-38zM222 186h38v32h-38z"/></g><circle cx="1010" cy="214" r="34" fill="#7FA08A"/><path d="M1006 236h8v34h-8z" fill="#33466B"/><path d="M0 266h1160v34H0Z" fill="#A9C0DF"/></svg>';
  const house = (h, i = 0) => h.photos?.[0] ? `<img class="art" loading="lazy" src="${esc(h.photos[0])}" alt="${esc(h.address)}">` : `<svg class="art" role="img" aria-label="Drawing of a made-up home" viewBox="0 0 390 256"><rect width="390" height="256" fill="#DCE7F6"/><circle cx="330" cy="54" r="22" fill="#fff"/><path d="M0 176c90-26 180-4 260-20s100 0 130-6v106H0Z" fill="#C3D5EC"/><path d="M84 120h222v104H84z" fill="#fff"/><path d="M62 124 195 42l133 82Z" fill="${i % 2 ? '#33466B' : '#021124'}"/><path d="M176 154h38v70h-38z" fill="#D22630"/><path d="M106 146h46v38h-46zM238 146h46v38h-46z" fill="#B9CBE6"/><path d="M0 222h390v34H0z" fill="#A9C0DF"/></svg>`;

  // ---- Preview key arrives once in the address, then is kept on this device and removed from the address.
  let preview = store.get('ft-preview'), open = false, token = store.get('ft-token'), who = null, homes = [], find = { place: '', max: '', beds: '' };
  const m = location.hash.match(/^#preview=([a-f0-9]{32})$/); if (m) { preview = m[1]; store.set('ft-preview', preview); history.replaceState(null, '', location.pathname + '#homes'); }
  async function call(action, body = {}) {
    const r = await fetch(DB + 'ft-homes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...body, ...(preview ? { preview } : {}), ...(token ? { token } : {}) }), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({})); if (r.ok) return j;
    if (j.locked) { token = ''; who = null; store.set('ft-token', ''); }
    throw Object.assign(Error(j.error || 'Something went wrong. Please try again.'), j);
  }

  // ---- The DPA check
  const lead = { price: 350000, credit: 640, income: 75000 }, id = 'DPA-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8).toUpperCase(), born = new Date().toISOString();
  const years = () => { const [y, mo, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()).split('-').map(Number), last = y - (mo > 4 || (mo === 4 && d > 15) ? 1 : 2); return { offered: [last - 1, last, last + 1], needed: [last, last - 1], early: y > last + 1 }; };
  const taxOk = () => { const { offered, needed, early } = years(), t = lead.taxes || []; return needed.every((y) => t.includes(y)) || (early && offered.slice(1).every((y) => t.includes(y))); };
  const JOBS = [['employed_2_years', 'Same job for two years', true], ['switched_jobs_2_years', 'Switched jobs, but worked two years', true], ['recent_college_graduate', 'Just graduated college', true], ['in_and_out_of_work', 'In and out of work', false]];
  const slide = (n, label, min, max, step, show) => ({ h: label, body: () => `<div class="val" id="v">${show(lead[n])}</div><input type="range" aria-label="${label}" min="${min}" max="${max}" step="${step}" value="${lead[n]}">`, wire: (d) => { $('input', d).oninput = (e) => { lead[n] = +e.target.value; $('#v', d).textContent = show(lead[n]); }; }, ok: () => true });
  const pick = (n, h, list) => ({ h, body: () => `<div class="opts">${list.map(([v, t]) => `<button type="button" class="opt" data-v="${v}" aria-pressed="${lead[n] === v}">${t}</button>`).join('')}</div>`, wire: (d, next) => d.querySelectorAll('.opt').forEach((b) => b.onclick = () => { lead[n] = b.dataset.v; next(); }), auto: true });
  const STEPS = [
    { ...pick('first', 'Will this be your first home?', [['yes', 'Yes, my first home'], ['no', "No, I've owned a home"]]), note: "Haven't owned a home in the last three years? Many programs still count you as a first-time buyer, so choose yes." },
    { h: 'Where in Florida do you want to live?', body: () => `<label class="f">City<input id="city" autocomplete="address-level2" value="${esc(lead.city)}"></label><label class="f">ZIP code<input id="zip" inputmode="numeric" autocomplete="postal-code" maxlength="5" value="${esc(lead.zip)}"></label>`,
      ok: (d) => { lead.city = $('#city', d).value.trim(); lead.zip = $('#zip', d).value.trim(); return lead.city.length < 2 ? 'Enter the city.' : /^3[234]\d{3}$/.test(lead.zip) || 'Enter a Florida ZIP code.'; } },
    slide('credit', 'About what is your credit score?', 500, 800, 1, String),
    slide('income', 'What is your household income?', 30000, 200000, 1000, money),
    pick('job', 'How have the last two years of work looked?', JOBS),
    { h: 'Which tax returns have you filed?', body: () => `<div class="opts">${[...years().offered, 0].map((y) => `<button type="button" class="opt" data-y="${y}" aria-pressed="${!!lead.taxes && (y ? lead.taxes.includes(y) : !lead.taxes.length)}">${y || "I didn't file"}</button>`).join('')}</div>`,
      wire: (d) => d.querySelectorAll('.opt').forEach((b) => b.onclick = () => { const y = +b.dataset.y; lead.taxes = !y ? [] : (lead.taxes || []).includes(y) ? lead.taxes.filter((x) => x !== y) : [...(lead.taxes || []), y]; d.querySelectorAll('.opt').forEach((o) => o.setAttribute('aria-pressed', +o.dataset.y ? lead.taxes.includes(+o.dataset.y) : !lead.taxes.length)); }), ok: () => !!lead.taxes || 'Tap every year you filed.' },
    { h: 'Where should we send your results?', body: () => `<label class="f">First name<input id="fn" autocomplete="given-name" value="${esc(lead.fn)}"></label><label class="f">Last name<input id="ln" autocomplete="family-name" value="${esc(lead.ln)}"></label><label class="f">Mobile number<input id="ph" type="tel" autocomplete="tel" value="${esc(lead.ph)}"></label><label class="f">Email<input id="em" type="email" autocomplete="email" value="${esc(lead.em)}"></label><label class="ck"><input id="ok" type="checkbox" ${lead.ok ? 'checked' : ''}><span>Yes, call and text me with updates about my readiness and application status</span></label><p class="mut" style="font-size:15px">By tapping Get my results, you agree to our <a href="${DPA}/terms/">Terms</a> and <a href="${DPA}/privacy/">Privacy Policy</a>.</p>`,
      ok: (d) => { for (const n of ['fn', 'ln', 'ph', 'em']) lead[n] = $('#' + n, d).value.trim(); lead.ok = $('#ok', d).checked; const p = lead.ph.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return !lead.fn || !lead.ln ? 'Enter your first and last name.' : !/^[2-9]\d{9}$/.test(p) ? 'Enter a 10-digit mobile number.' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.em) || 'Enter your email.'; }, go: 'Get my results' },
  ];
  let step = 0, sent = null;
  const score = () => 25 * [lead.credit >= 640, lead.income >= 70000, JOBS.find((j) => j[0] === lead.job)?.[2], taxOk()].filter(Boolean).length;
  async function send() {
    const yn = (b) => (b ? 'Yes' : 'No'), job = !!JOBS.find((j) => j[0] === lead.job)?.[2], tax = taxOk(), s = score(), now = new Date().toISOString(), repeat = lead.first === 'no', phone = lead.ph.replace(/\D/g, '').slice(-10);
    const gaps = [['credit', lead.credit >= 640], ['dti', lead.income >= 70000], ['job', job], ['taxes', tax]].filter((g) => !g[1]).map((g) => g[0]);
    const lid = repeat ? id.replace('DPA-', 'DPA-REPEAT-') : id, y = years().offered;
    const body = { lead_id: lid, item_name: lead.fn + ' ' + lead.ln, ...window.DpaLeadAttribution, source: 'FT Homebuyers', site: 'fthomebuyers.com', created_at: born, last_updated_at: now, submission_stage: 'FT Homebuyers DPA check', submit_type: repeat ? 'repeat_buyer_capture' : 'final_submit', first_home: lead.first, state: 'FL', city: lead.city, zip: lead.zip, home_price: lead.price, estimated_dpa: Math.round(help(lead.price)),
      first_name: lead.fn, last_name: lead.ln, email: lead.em, phone, voice_consent: { requested: false, disclosure_version: '2026-12-01', capture_method: 'optional_web_checkbox' }, marketing_email_consent: { opted_in: false, version: '2026-12-02', capture_method: 'optional_web_checkbox' },
      sms_consent: { opted_in: !!lead.ok, disclosure_version: '2026-12-01', disclosure_text: 'Yes, call and text me with updates about my readiness and application status', source_url: location.origin + location.pathname, client_submitted_at: now },
      readiness_score: s, credit_score: lead.credit, household_income: lead.income, employment_history: lead.job, tax_return_history: !lead.taxes.length ? 'not_filed_recently' : tax ? 'filed_2_years' : 'filed_1_year', tax_years_asked: y, tax_years_filed: lead.taxes, credit_answered: 'Yes', income_answered: 'Yes', employment_answered: 'Yes', taxes_answered: 'Yes',
      credit_640_plus: yn(lead.credit >= 640), income_70k_plus: yn(lead.income >= 70000), job_history_2yrs: yn(job), tax_returns_2yrs: yn(tax), route: gaps.length ? gaps.map((g) => g + '_review').join('|') : 'qualified_begin_application', results_url: gaps.length ? DPA + '/prephub?' + gaps.map((g) => g + '=1').join('&') + '&score=' + s + '&lead=' + encodeURIComponent(lid) : DPA, final_submitted: 'Yes', final_submitted_at: now,
      application_terms: { version: '2026-12-23', accepted_at: now, text: 'By tapping Get my results, you agree to our Terms and Privacy Policy.' }, form_version: 'ft-homebuyers-2026-12-26' };
    const r = await fetch(DB + 'prephub-intake', { method: repeat ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY }, body: JSON.stringify(body), signal: AbortSignal.timeout(25000) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.ok !== true) throw Error(j.error || "We couldn't save that. Your answers are still here, so please try again.");
    return { score: s, repeat };
  }

  // ---- Screens
  const put = (html) => { view.innerHTML = html; scrollTo(0, 0); return view; };
  const fail = (d, e) => { let p = $('.err', d); if (!p) { p = document.createElement('p'); p.className = 'err'; p.setAttribute('role', 'alert'); ($('.btn', d) || d.lastChild).before(p); } p.textContent = e.name === 'TimeoutError' || e.name === 'TypeError' ? "We couldn't connect. Check your signal and try again." : e.message; };
  const busy = async (b, d, fn) => { const t = b.innerHTML; b.disabled = true; b.textContent = 'One moment'; try { await fn(); } catch (e) { if (e.locked) return location.hash = '#book'; b.disabled = false; b.innerHTML = t; fail(d, e); } };
  const S = {
    home() {
      const d = put(`<section class="hero"><div class="say"><h1>First-time homebuyers, get up to <span class="red">$35K</span></h1><p>You're in the right place. We only help people buy their first home, from getting ready to getting the keys.</p></div>
        <div class="est"><div class="pair"><span class="mut">Home price</span><strong id="pr"></strong></div><input id="rng" type="range" aria-label="Home price" min="200000" max="700000" step="5000" value="${lead.price}"><div><span class="mut">You could get up to</span><div class="big" id="am"></div></div><a class="btn" href="#check">Check my DPA eligibility</a></div><div class="wide">${ART}</div></section>
        <section class="how"><div><div><h2>Only buyers. Only your first home.</h2><p class="mut" style="margin-top:14px;max-width:34ch">FT stands for First-Time. We don't list homes for sellers or handle rentals. Everything here is built to get you ready and get you home.</p></div><ol><li><b>Check where you stand</b><span class="mut">A few quick questions about you. No credit pull.</span></li><li><b>Fix what's missing</b><span class="mut">PrepHub gives you a plan for credit, income, work history and taxes.</span></li><li><b>Get pre-approved</b><span class="mut">We take your application and process your file.</span></li></ol></div></section>`);
      const draw = () => { $('#pr', d).textContent = money(lead.price); $('#am', d).textContent = money(help(lead.price)); }; $('#rng', d).oninput = (e) => { lead.price = +e.target.value; draw(); }; draw();
    },
    check() {
      if (sent) return S.result();
      const st = STEPS[step], d = put(`<div class="bar"><i style="width:${(step + 1) / STEPS.length * 100}%"></i></div><form class="col" novalidate><button type="button" class="link" id="bk">Back</button><h2>${st.h}</h2>${st.body()}${st.note ? `<p class="mut">${st.note}</p>` : ''}${st.auto ? '' : `<button class="btn">${st.go || 'Continue'}</button>`}</form>`);
      const next = () => { step++; S.check(); }; $('#bk', d).onclick = () => { if (step) { step--; S.check(); } else location.hash = '#home'; }; st.wire?.(d, next);
      $('form', d).onsubmit = (e) => { e.preventDefault(); if (st.auto) return; const ok = st.ok(d); if (ok !== true) return fail(d, Error(ok)); if (!st.go) return next(); busy($('form .btn', d), $('form', d), async () => { sent = await send(); S.result(); }); };
    },
    result() {
      const r = sent;
      put(r.repeat ? `<div class="col"><h2>Thanks, ${esc(lead.fn)}. We have your information.</h2><p>FT Homebuyers is only for first-time buyers. Our team at DPA Help Center will look at what's open to you and reach out.</p><a class="btn" href="${DPA}/book">Book my call</a></div>`
        : `<div class="col"><span class="mut">Your readiness score</span><div class="val red">${r.score}%</div><h2>${r.score === 100 ? "You're DPA ready." : `You're ${r.score}% ready, and we're here to help you get to 100%.`}</h2><p>On a ${money(lead.price)} home, you could get up to <b>${money(help(lead.price))}</b> toward your down payment / closing costs if you qualify.</p><p class="mut">We sent your next step to ${esc(lead.em)}.</p><a class="btn" href="${DPA}/book">Book my call</a><a class="btn line" href="${DPA}/prephub">Open my PrepHub</a></div>`);
    },
    async homes() {
      const d = put(`<form class="find"><input class="w" id="pl" aria-label="City or ZIP" placeholder="City or ZIP" value="${esc(find.place)}"><select id="mx" aria-label="Highest price"><option value="">Any price</option>${[300, 400, 500, 700].map((v) => `<option value="${v}000" ${find.max == v + '000' ? 'selected' : ''}>Up to $${v}K</option>`).join('')}</select><select id="bd" aria-label="Bedrooms"><option value="">Any beds</option>${[2, 3, 4].map((v) => `<option ${find.beds == v ? 'selected' : ''} value="${v}">${v} or more beds</option>`).join('')}</select></form><div class="homes" aria-live="polite"><p class="mut">Loading homes</p></div>`), box = $('.homes', d);
      const load = async () => { find = { place: $('#pl', d).value, max: $('#mx', d).value, beds: $('#bd', d).value }; try { homes = (await call('search', find)).homes; box.innerHTML = homes.length ? homes.map((h, i) => `<a class="home" href="#h/${encodeURIComponent(h.id)}">${house(h, i)}<strong>${money(h.price)}</strong><span>${h.beds} bed, ${h.baths} bath, ${h.sqft?.toLocaleString()} sq ft</span><small>${esc(h.address)}, ${esc(h.city)}</small><span class="up">Get up to ${k(help(h.price))}</span><small>Click here, see details</small></a>`).join('') : '<p>No homes match. Try a nearby city or a higher price.</p>'; } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; } };
      $('form', d).onsubmit = (e) => { e.preventDefault(); load(); }; $('#mx', d).onchange = $('#bd', d).onchange = load; $('#pl', d).onchange = load; await load();
    },
    async h(hid) {
      if (!homes.length) homes = (await call('search')).homes; const i = homes.findIndex((x) => x.id === hid), h = homes[i]; if (!h) return location.hash = '#homes';
      const d = put(`<div class="one"><div>${house(h, i)}</div><div class="in"><a class="link" href="#homes">Back to homes</a><h2>${money(h.price)}</h2><p>${h.beds} bed, ${h.baths} bath, ${h.sqft?.toLocaleString()} sq ft<br><span class="mut">${esc(h.address)}, ${esc(h.city)}, ${h.state} ${h.zip || ''}</span></p><h2 class="red">Get up to ${k(help(h.price))}</h2><p class="mut">Toward your down payment / closing costs</p><button class="btn" id="ck">Check DPA eligibility</button>${token ? '<button class="btn dark" id="bs">Book a showing</button>' : `<button class="btn lock" id="bs">${LOCK}Book a showing</button>`}<p class="mut" style="font-size:14px">For those who qualify, program rules apply. Listed by ${esc(h.brokerage)}.</p></div></div>`);
      $('#ck', d).onclick = () => { lead.price = h.price; location.hash = '#check'; }; $('#bs', d).onclick = () => { store.set('ft-home', h.id); location.hash = '#book'; };
    },
    async book() {
      if (token && !who) try { who = await call('me'); } catch (e) { if (!e.locked) throw e; }
      if (!token) return S.unlock(); if (!who.signed) return S.realtor(); return S.pick();
    },
    unlock() {
      const d = put(`<form class="col" novalidate><h2>Showings unlock when you're pre-approved</h2><button type="button" class="link" id="tour" style="align-self:flex-start">See how it works</button><label class="f">Pre-approval code<input id="code" autocomplete="one-time-code" autocapitalize="characters" placeholder="From your text"></label><label class="f">Mobile number<input id="mob" type="tel" autocomplete="tel"></label><button class="btn dark">Unlock</button><h2 style="margin-top:20px">No code yet?</h2><p class="mut">Answer a few questions and we'll help you get pre-approved.</p><a class="btn" href="#check">Get pre-approved</a></form>`);
      $('#tour', d).onclick = tour; if (!store.get('ft-toured')) { store.set('ft-toured', '1'); tour(); }
      $('form', d).onsubmit = (e) => { e.preventDefault(); busy($('.btn', d), $('form', d), async () => { const r = await call('unlock', { code: $('#code', d).value, phone: $('#mob', d).value }); token = r.token; store.set('ft-token', token); who = r; tabs(); S.realtor(); }); };
    },
    realtor() {
      const a = who.agent; if (!a) return put(`<div class="col"><h2>Showings unlocked</h2><p>We're matching you with a realtor in your area. We'll text you as soon as you have one.</p></div>`);
      const d = put(`<div class="col who"><h2>Showings unlocked</h2><p class="mut">Your DPA preferred realtor is</p>${a.photo ? `<img class="face" src="${esc(a.photo)}" alt="">` : '<svg class="face" aria-hidden="true" viewBox="0 0 168 168"><rect width="168" height="168" fill="#DCE7F6"/><circle cx="84" cy="66" r="30" fill="#33466B"/><path d="M24 172c0-44 30-64 60-64s60 20 60 64Z" fill="#021124"/></svg>'}<h2>${esc(a.name)}</h2><p>Pick any home and time. ${esc(a.first)} meets you there and shows it to you.</p><button class="btn" id="go">Book a showing</button><button class="link" id="df">Request a different realtor</button></div>`);
      $('#go', d).onclick = () => (who.signed ? S.pick() : S.sign());
      $('#df', d).onclick = (e) => busy(e.target, d.firstChild, async () => { const r = await call('different'); who = r; if (r.changed) S.realtor(); else { S.realtor(); $('#df').textContent = 'No one else is open in your area yet.'; } });
    },
    sign() {
      const d = put(`<form class="col" novalidate><h2>Sign once before your first showing</h2><div class="rows"><div><span>Your brokerage</span><b>FT Homebuyers</b></div><div><span>Your realtor</span><b>${esc(who.agent.name)}</b></div><div><span>What your realtor is paid</span><b>[AMOUNT OR RATE]</b></div></div><p class="mut">[AGREEMENT FROM YOUR ATTORNEY GOES HERE]</p><label class="f">Type your full name to sign<input id="nm" autocomplete="name"></label><button class="btn">Sign and pick a time</button></form>`);
      $('form', d).onsubmit = (e) => { e.preventDefault(); busy($('.btn', d), $('form', d), async () => { who = await call('sign', { name: $('#nm', d).value }); S.pick(); }); };
    },
    async pick() {
      if (!homes.length) homes = (await call('search')).homes; const h = homes.find((x) => x.id === store.get('ft-home'));
      const list = (who.showings || []).map((s) => `<div><span>${s.status === 'confirmed' ? 'Confirmed' : 'Waiting for your realtor'}</span><b>${esc(s.address)}</b><span>${s.day} at ${s.time}</span></div>`).join('');
      if (!h) return put(`<div class="col"><h2>Your showings</h2>${list ? `<div class="rows">${list}</div>` : '<p>Pick a home, then tap Book a showing.</p>'}<a class="btn" href="#homes">See homes</a></div>`);
      const slots = (await call('times')).slots, days = [...new Set(slots.map((s) => s.day))]; let day = days[0], at = '';
      const draw = () => { const d = put(`<div class="col"><span class="mut">Your realtor is ${esc(who.agent.name)}</span><h2>Pick a time to see ${esc(h.address)}</h2>${days.length ? `<label class="f">Day<select id="dy" class="opt">${days.map((x) => `<option ${x === day ? 'selected' : ''}>${x}</option>`).join('')}</select></label><div class="slots">${slots.filter((s) => s.day === day).map((s) => `<button class="opt" data-at="${s.at}" aria-pressed="${at === s.at}">${s.time}</button>`).join('')}</div><button class="btn" id="bk" ${at ? '' : 'disabled'}>Book a showing</button>` : `<p>${esc(who.agent.first)} has no open times this week. Check back tomorrow.</p>`}</div>`);
        if (!days.length) return; $('#dy', d).onchange = (e) => { day = e.target.value; at = ''; draw(); }; d.querySelectorAll('.slots .opt').forEach((b) => b.onclick = () => { at = b.dataset.at; draw(); });
        $('#bk', d).onclick = (e) => busy(e.target, d.firstChild, async () => { who = await call('book', { home: h.id, slot: at }); store.set('ft-home', ''); S.pick(); }); };
      draw();
    },
  };
  function tour() {
    const T = [['Shop all you want', "Search and save homes any time. You don't need a code for that."], ['Get pre-approved', 'We text your pre-approval code to you.'], ['Enter your code', 'Showings unlock, and we assign your DPA preferred realtor.'], ['Pick a home and a time', 'You sign one form the first time. Then your realtor meets you there and shows you the home.']]; let i = 0;
    const g = document.createElement('dialog'); document.body.append(g); g.onclose = () => g.remove();
    const draw = () => { g.innerHTML = `<div><div class="pair"><span class="mut">${i + 1} of 4</span><button class="link" id="sk">Skip</button></div><h2>${T[i][0]}</h2><p class="mut" style="min-height:78px">${T[i][1]}</p><button class="btn" id="nx">${i < 3 ? 'Next' : 'Got it'}</button></div>`; $('#sk', g).onclick = () => g.close(); $('#nx', g).onclick = () => { if (i < 3) { i++; draw(); } else g.close(); }; $('#nx', g).focus(); };
    draw(); g.showModal();
  }
  function tabs() {
    const n = $('#tabs'), at = location.hash.slice(1).split('/')[0]; n.hidden = !open; if (!open) return;
    n.innerHTML = [['homes', 'Homes'], ['check', 'My DPA'], ['prephub', 'PrepHub'], ['book', 'Book']].map(([h, t]) => `<a href="${h === 'prephub' ? DPA + '/prephub' : '#' + h}" ${at === h || (h === 'homes' && at === 'h') ? 'aria-current="page"' : ''}>${h === 'book' && !token ? LOCK : ''}${t}</a>`).join('');
  }
  async function route() {
    let [p, a] = location.hash.slice(1).split('/'); if (!S[p] || !['home', 'check', 'homes', 'h', 'book'].includes(p) || (!open && ['homes', 'h', 'book'].includes(p))) p = 'home';
    tabs(); try { await S[p](a && decodeURIComponent(a)); } catch (e) { put(`<div class="col"><h2>That didn't load</h2><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`); }
  }
  addEventListener('hashchange', route);
  const waits = /^#(homes|h\/|book)/.test(location.hash); if (!waits) route();
  call('state').then((s) => { open = s.live || s.preview; if (preview && !s.preview) { preview = ''; store.set('ft-preview', ''); } $('#flag').hidden = !s.preview; if (open || waits) waits ? route() : tabs(); }).catch(() => { if (waits) route(); });
})();
