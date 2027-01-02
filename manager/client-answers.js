// What a client told us on the website, and what they agreed to, inside their file in the Manager.
(() => {
  const SAVED = { 0: '$0', '1-2500': 'Under $2,500', '2500-5000': '$2,500 to $5,000', '5000-10000': '$5,000 to $10,000', '10000-15000': '$10,000 to $15,000', '15000-20000': '$15,000 to $20,000', '20000-30000': '$20,000 to $30,000', '30000-50000': '$30,000 to $50,000', '50000+': '$50,000+' };
  const WORK = { employed_2_years: 'Same employer, past two years', switched_jobs_2_years: 'Switched jobs, worked two years', switched_jobs_continuous_2_years: 'Switched jobs, worked two years', recent_college_graduate: 'Just graduated college', in_and_out_of_work: 'In and out of work' };
  const PAY = { w2: 'W-2', 1099: '1099', both: 'W-2 and 1099' };
  const NEED = { credit: 'Credit', dti: 'Income and debts', income: 'Income and debts', job: 'Job history', employment: 'Job history', taxes: 'Taxes', tax: 'Taxes' };
  const yes = v => v === true || /^(yes|true)$/i.test(v || '') ? 'Yes' : v === false || /^(no|false)$/i.test(v || '') ? 'No' : '';
  const plain = v => v ? String(v).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : '';
  // The exact dollars only count while they match the range. A range picked on a call takes over.
  const inRange = a => { const [lo, hi] = String(a.savings_range || '').split('-').map(Number), n = a.savings_amount; return Number.isFinite(n) && (a.savings_range === '0' ? n === 0 : n >= lo && n < hi); };
  const answers = b => {
    const a = b.assessment || {}, years = Array.isArray(a.tax_years_filed) ? a.tax_years_filed : null;
    return [['Saved toward a home', inRange(a) ? '$' + a.savings_amount.toLocaleString('en-US') : SAVED[a.savings_range]], ['People in the home', a.household_size >= 6 ? '6+' : a.household_size || ''], ['Job history', WORK[b.employment] || plain(b.employment)], ['How they’re paid', PAY[a.pay_type]],
      ['Healthcare, school, first responder or military', a.hometown_job === undefined ? '' : yes(a.hometown_job)], ['Taxes filed', years?.length ? years.join(', ') : years ? 'Didn’t file' : b.taxes === 'filed_2_years' ? 'Last 2 years' : plain(b.taxes)], ['First home', yes(a.first_home)],
      ['Still needs', b.dpaReady ? 'Nothing, 100% ready' : [...new Set((b.focus || []).map(f => NEED[String(f).toLowerCase()] || plain(f)))].join(', ')], ['Came from', b.source + (a.utm_term ? ' · searched “' + a.utm_term + '”' : '')], ['Came in', b.cameIn]];
  };
  // say: { call, text, email, app }. call 'terms' means they may call us, but Daisy may not call them.
  const SAID = { yes: 'Agreed', terms: 'Only when they call us', no: 'Didn’t agree', stopped: 'Asked us to stop' };
  const agreed = say => [['Calls', SAID[say.call]], ['Texts', SAID[say.text]], ['Emails', SAID[say.email]]];
  const tile = ([label, value], none) => { const d = document.createElement('div'), s = document.createElement('span'), v = document.createElement('strong'); d.className = 'detail'; s.textContent = label; v.textContent = value || none; if (/^(Didn’t agree|Only when|Asked us)/.test(value || '')) v.style.color = '#D22630'; d.append(s, v); return d; };
  const section = (title, rows, none) => {
    const s = document.createElement('section'), b = document.createElement('button'), body = document.createElement('div'), grid = document.createElement('div'); s.className = 'drawer-section'; b.className = 'drawer-section-toggle'; b.type = 'button'; b.setAttribute('aria-expanded', 'true'); b.innerHTML = '<span></span><i>⌄</i>'; b.firstChild.textContent = title;
    body.className = 'drawer-section-body'; grid.className = 'detail-grid'; grid.append(...rows.map(r => tile(r, none))); body.append(grid); s.append(b, body); b.onclick = () => b.setAttribute('aria-expanded', String(!s.classList.toggle('collapsed'))); return s;
  };
  // Their savings, picked on a call. It saves to the same record the website form and Program Tracks use.
  window.savingsPick = (a, save) => {
    const s = document.createElement('select'); let was = a?.savings_range || ''; s.className = 'sv-pick'; s.setAttribute('aria-label', 'Savings');
    for (const [v, t] of [...(was ? [] : [['', 'Not answered']]), ['0', SAVED[0]], ...Object.entries(SAVED).filter(([v]) => v !== '0')]) { const o = document.createElement('option'); o.value = v; o.textContent = v === was && inRange(a) && v !== '0' ? '$' + a.savings_amount.toLocaleString('en-US') : t; s.append(o); }
    s.value = was; s.onclick = e => e.stopPropagation(); s.onchange = async () => { const v = s.value; if (!v) return; s.disabled = true; try { await save(v); was = v; } catch (e) { console.warn('Savings not saved:', e.message); s.value = was; } finally { s.disabled = false; s.blur(); } }; return s;
  };
  // Goes right under Buyer details. The agreement and application page load a moment later.
  window.mountClientAnswers = async (box, b, load, save) => {
    const after = box.querySelector('.drawer-section'), told = section('What they told us', answers(b), 'Not answered'), perm = section('What they agreed to', [['Calls', ''], ['Texts', ''], ['Emails', ''], ['Application', '']], 'Checking…');
    if (save) told.querySelector('.detail-grid').firstChild.querySelector('strong').replaceChildren(window.savingsPick(b.assessment, save));
    after.after(told, perm);
    let rows; try { const say = await load(b.dbId) || {}; rows = [...agreed(say), ['Application', say.app || 'Not started']]; } catch (e) { console.warn('Agreement unavailable:', e.message); rows = [['Calls', ''], ['Texts', ''], ['Emails', ''], ['Application', '']].map(([k]) => [k, 'Could not load']); }
    if (perm.isConnected) perm.querySelector('.detail-grid').replaceChildren(...rows.map(r => tile(r, 'No record')));
  };
})();
