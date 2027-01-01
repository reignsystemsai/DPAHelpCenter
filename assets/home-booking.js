// The step after the homepage questions: pick a call time, right on the page.
(() => {
  const API = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/home-booking';
  const TZ = 'America/New_York';
  const part = (options, timeZone = TZ) => new Intl.DateTimeFormat('en-US', { timeZone, ...options });
  const keyOf = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(d);
  const hour = (d) => Number(part({ hour: 'numeric', hourCycle: 'h23' }).format(d));
  const time = (d) => part({ hour: 'numeric', minute: '2-digit' }).format(d);
  const when = (d) => part({ weekday: 'long', month: 'long', day: 'numeric' }).format(d) + ' at ' + time(d) + ' ET';
  const PARTS = [['Morning', 0, 12], ['Afternoon', 12, 16], ['Evening', 16, 24]];
  const make = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const pick = (cls, on, action, off) => { const b = make('button', '', cls); b.type = 'button'; b.disabled = Boolean(off); b.setAttribute('aria-pressed', String(on)); b.onclick = action; return b; };

  async function call(who, action, extra) {
    const control = new AbortController(), timer = setTimeout(() => control.abort(), 30000);
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: control.signal,
        body: JSON.stringify({ action, lead_id: who.leadId, email: who.email, ...extra }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(Error(j.error || 'Booking is temporarily unavailable. Please try again.'), { status: r.status });
      return j;
    } catch (e) { throw e.name === 'AbortError' ? Error('That took too long. Please try again.') : e; }
    finally { clearTimeout(timer); }
  }

  // Straight into their application. We already have their details, so nothing is typed twice.
  let opening = false;
  async function apply(who) {
    if (opening) return;
    opening = true;
    try { sessionStorage.setItem('dpa-apply-prefill', JSON.stringify({ firstName: who.name, lastName: who.last, email: who.email, phone: who.phone })); } catch { /* the page asks instead */ }
    let to = '/application/?lead=' + encodeURIComponent(who.leadId || '');
    try { to = (await call(who, 'application')).application || to; } catch { /* the application page confirms their email */ }
    opening = false;
    window.top.location.assign(to);
  }

  const AREAS = [['credit', 'Credit'], ['dti', 'Income'], ['job', 'Work history'], ['taxes', 'Taxes']];
  const named = (list) => list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list.at(-1);
  const heading = (text) => { const h = make('h2', text, 'big'); h.tabIndex = -1; return h; };
  const top = (box) => (document.getElementById('fx') || box).scrollIntoView({ behavior: 'smooth', block: 'start' });

  function booked(box, who, r) {
    const d = new Date(r.booked), phone = String(who.phone || '').replace(/\D/g, '').slice(-10);
    const sub = make('p', r.completed ? 'Your call with us is complete.' : when(d) + '. We’ll call you at ', 'sub');
    if (!r.completed) { const n = make('span', phone.length === 10 ? `(${phone.slice(0, 3)}) •••-••${phone.slice(-2)}.` : 'the number you gave us.'); n.style.whiteSpace = 'nowrap'; sub.append(n); }
    const h = heading(r.completed ? 'We already spoke.' : who.name ? `Talk soon, ${who.name}.` : 'Talk soon.');
    const next = make('div', '', 'nxt');
    if (r.ready) {
      const a = make('button', 'Begin application', 'dpa-final-btn'); a.type = 'button';
      a.onclick = () => { a.textContent = 'Opening your application…'; apply(who); setTimeout(() => { a.textContent = 'Begin application'; }, 12000); };
      next.append(make('h3', 'Your next step is your application'), make('p', 'It takes about 5 to 10 minutes. Finish it before your call and we can move faster.'), a);
    } else {
      const a = make('a', 'Log in to PREPHUB', 'dpa-final-btn'); a.href = r.prephub || '/prephub/';
      // The sign-in page fills in the email they just gave us.
      a.onclick = () => { try { localStorage.setItem('dpa_prephub_email', String(who.email || '').trim().toLowerCase()); } catch { /* they can type it */ } };
      next.append(make('h3', 'Last step: log in to PREPHUB'), make('p', 'Take a look around and start your preparation plan before your call.'), a);
    }
    box.replaceChildren(make('div', r.already && !r.completed ? 'You’re already booked' : 'You’re booked', 'dpa-question-kicker'), h, sub, next);
    h.focus({ preventScroll: true }); top(box);
  }

  function schedule(box, who, first) {
    let days, keys, day, period, slot, busy = false, timer;
    const note = make('p', '', 'err'), go = make('button', 'Pick a time', 'dpa-submit'), strip = make('div', '', 'dys'), parts = make('div', '', 'pts'), times = make('div', '', 'tms');
    note.setAttribute('role', 'alert'); go.type = 'button'; strip.tabIndex = -1;
    const utc = (k, o) => part(o, 'UTC').format(new Date(k + 'T12:00:00Z'));
    const arrow = (text, label, by) => { const b = make('button', text); b.type = 'button'; b.setAttribute('aria-label', label); b.onclick = () => strip.scrollBy({ left: by * strip.clientWidth, behavior: 'smooth' }); return b; };
    const back = arrow('←', 'Earlier dates', -1), more = arrow('→', 'Later dates', 1);
    const arrows = () => { back.disabled = strip.scrollLeft < 4; more.disabled = strip.scrollLeft > strip.scrollWidth - strip.clientWidth - 4; };
    const choose = (k) => { day = k; slot = null; note.textContent = ''; draw(); };

    function load(slots) {
      days = {}; slots.map((s) => new Date(s)).forEach((d) => (days[keyOf(d)] ||= []).push(d));
      keys = Object.keys(days).sort(); if (!days[day]) day = keys[0]; slot = null;
      strip.replaceChildren(...keys.map((k) => { const b = pick('', false, () => choose(k)); b.dataset.k = k; b.append(utc(k, { weekday: 'short' }), make('b', utc(k, { day: 'numeric' })), utc(k, { month: 'short' })); return b; }));
      draw(); requestAnimationFrame(arrows);
    }
    function draw() {
      if (!day) { times.replaceChildren(make('p', 'No open times right now. Call us at (833) 302-8953.', 'sub')); parts.replaceChildren(); go.hidden = true; return; }
      go.hidden = false;
      for (const b of strip.children) b.setAttribute('aria-pressed', String(b.dataset.k === day));
      const inside = (d, p) => hour(d) >= p[1] && hour(d) < p[2], open = PARTS.filter((p) => days[day].some((d) => inside(d, p)));
      if (!open.includes(period)) period = open.find((p) => p[0] === 'Afternoon') || open[0];
      parts.hidden = open.length < 2;
      parts.replaceChildren(...PARTS.map((p) => { const b = pick('', p === period, () => { period = p; slot = null; draw(); }, !open.includes(p)); b.textContent = p[0]; return b; }));
      times.replaceChildren(...days[day].filter((d) => inside(d, period)).map((d) => { const iso = d.toISOString(), b = pick('', iso === slot, () => { slot = iso; note.textContent = ''; draw(); times.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true }); }); b.textContent = time(d); return b; }));
      go.disabled = !slot || busy; go.classList.toggle('ready', Boolean(slot));
      go.textContent = busy ? 'Booking…' : slot ? `Book my call, ${part({ weekday: 'short' }).format(new Date(slot))} ${part({ month: 'short', day: 'numeric' }).format(new Date(slot))}, ${time(new Date(slot))}` : 'Pick a time';
    }
    // The chosen day follows the dates on screen, so nobody books a day they can't see.
    strip.onscroll = () => {
      arrows(); clearTimeout(timer);
      timer = setTimeout(() => {
        if (busy || !strip.isConnected || !keys.length) return;
        const width = strip.clientWidth / 6, from = Math.round(strip.scrollLeft / width), at = keys.indexOf(day);
        if (at < from || at > from + 5) choose(keys[from]);
      }, 160);
    };
    let x = null, left = 0, moved = false;
    strip.onpointerdown = (e) => { if (e.pointerType === 'mouse') { x = e.clientX; left = strip.scrollLeft; moved = false; } };
    strip.onpointermove = (e) => { if (x !== null && Math.abs(e.clientX - x) > 5) { moved = true; strip.classList.add('drag'); strip.scrollLeft = left - (e.clientX - x); } };
    strip.onpointerup = strip.onpointerleave = () => { x = null; strip.classList.remove('drag'); };
    strip.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); moved = false; } }, true);

    go.onclick = async () => {
      if (!slot || busy) return;
      busy = true; note.textContent = ''; draw();
      try { booked(box, who, await call(who, 'book', { slot })); return; }
      catch (e) {
        note.textContent = e.message;
        if (e.status === 409) try { const again = await call(who, 'slots'); if (again.booked) return booked(box, who, { ...again, already: true }); load(again.slots); } catch { /* keep the message */ }
      }
      busy = false; draw();
    };
    const gaps = AREAS.filter(([k]) => (who.gaps || []).includes(k)).map((a) => a[1]);
    const fix = who.repair && !first.ready, h = heading(fix ? `${who.name ? who.name + ', let’s' : 'Let’s'} work on your credit first.` : first.ready ? `You’re ${first.score}% ready to get pre-approved with the lender.` : `You’re ${first.score}% ready to get pre-approved with the lender, and we’re here to help you get to 100%.`), head = make('div', '', 'hd'), nav = make('div'), cal = make('div', '', 'cal');
    nav.append(back, more); head.append(make('h3', first.ready ? 'Book your call' : fix ? 'Book your free credit call' : `Book your free ${first.minutes}-minute call`), nav);
    if (!first.ready) h.classList.add('go');
    const fine = make('p', 'By tapping Book my call, you agree to our ', 'fine'), terms = make('a', 'Terms');
    terms.href = '/terms/'; terms.target = '_blank'; terms.rel = 'noopener'; fine.append(terms, '. Times are Eastern.');
    cal.append(head, strip, parts, times, note, go, fine);
    box.replaceChildren(make('div', fix ? 'Your next step' : 'Your readiness score', 'dpa-question-kicker'), h, make('p', first.ready ? 'You did the hard part. Pick a time for your next step toward your home.'
      : fix ? 'An FHA loan starts at a 580 score, and down payment assistance starts at 600. Pick a time and our credit team will go over what’s holding your score down and how to raise it.'
      : `${gaps.length ? named(gaps) + (gaps.length > 1 || gaps[0] === 'Taxes' ? ' are' : ' is') + ' all that’s left. ' : ''}Pick a time and we’ll go over it with you.`, 'sub'), cal);
    load(first.slots);
  }

  function side(who, r) {
    const list = document.getElementById('areas'), status = document.getElementById('finalScoreStatus');
    const num = document.getElementById('finalScoreNum');
    document.querySelector('#screenFinal .four')?.classList.remove('wait');
    if (num && r.score !== undefined) num.textContent = r.score + '%';
    if (status) status.textContent = r.ready ? 'Strong Match' : who.repair ? 'Credit comes first' : parseInt(num?.textContent, 10) >= 75 ? 'Almost Prepared' : 'Your plan is saved';
    if (!list) return;
    list.replaceChildren(...AREAS.map(([k, label]) => { const gap = !r.ready && (who.gaps || []).includes(k), li = make('li', label, gap ? 'gap' : ''); li.append(make('span', gap ? 'On your call' : 'Ready')); return li; }));
    list.hidden = false;
  }

  window.DpaHomeBooking = {
    apply,
    // Returns false when booking can't load, so the page falls back to its original results screen.
    async open(who) {
      const box = document.getElementById('homeBooking'); if (!box) return false;
      try {
        const first = await call(who, 'slots');
        if (first.prephub) return false; // under 100%: PREPHUB, not a calendar
        box.hidden = false;
        side(who, first);
        if (first.booked) booked(box, who, { ...first, already: true }); else schedule(box, who, first);
        return true;
      } catch (e) { console.warn('Homepage booking unavailable', e.message); return false; }
    },
  };
})();
