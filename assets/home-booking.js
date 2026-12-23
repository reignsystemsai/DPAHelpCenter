// The step after the homepage questions: pick a call time, right on the page.
(() => {
  const API = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/home-booking';
  const TZ = 'America/New_York';
  const css = `#homeBooking{--n:#021124;--r:#D22630;--m:#52617C;text-align:left;color:var(--n);font:16px/1.5 Inter,system-ui,sans-serif;background:linear-gradient(180deg,#fff,#EEF3FF);border-radius:26px;padding:22px 18px}
#homeBooking *{box-sizing:border-box}#homeBooking [hidden]{display:none}#homeBooking h2{font-size:clamp(27px,7vw,33px);font-weight:900;letter-spacing:-.03em;line-height:1.1;margin:18px 0 6px;color:var(--n)}#homeBooking h3{font-size:20px;font-weight:900;margin:0;color:var(--n)}
#homeBooking p{margin:3px 0;color:var(--m)}#homeBooking .sub{color:var(--r);font-weight:700;font-size:18px}
#homeBooking .score{display:flex;justify-content:space-between;align-items:end;color:var(--m);font-weight:600}#homeBooking .score b{font-size:27px;line-height:1;color:var(--n)}#homeBooking .bar{height:8px;border-radius:9px;background:#DDE5F5;margin-top:8px;overflow:hidden}#homeBooking .bar i{display:block;height:100%;background:var(--r);border-radius:9px}
#homeBooking .card{background:rgba(255,255,255,.8);border-radius:22px;padding:18px 14px;margin-top:16px;box-shadow:0 14px 40px rgba(2,17,36,.07)}
#homeBooking button{font-family:inherit;cursor:pointer;border:0}#homeBooking button:focus-visible,#homeBooking a:focus-visible{outline:3px solid #174f9a;outline-offset:2px}
#homeBooking .head{display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:15px}#homeBooking .move{background:none;color:var(--n);font-size:15px;font-weight:700;padding:8px 0}#homeBooking .move span{color:var(--r)}
#homeBooking .week{display:grid;grid-template-columns:repeat(7,1fr);gap:5px;margin:6px 0 10px}#homeBooking .day,#homeBooking .time,#homeBooking .part{background:#fff;color:var(--n);font-weight:600;font-size:15px;border-radius:14px;box-shadow:0 4px 14px rgba(2,17,36,.07)}
#homeBooking .day{padding:8px 0;display:flex;flex-direction:column;align-items:center;min-width:0;line-height:1.25}#homeBooking .day small{font-size:12px}#homeBooking .day b{font-size:18px}#homeBooking .day:disabled{opacity:.35;cursor:default;box-shadow:none}
#homeBooking .parts,#homeBooking .times{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}#homeBooking .part{height:42px;border-radius:99px}#homeBooking .part:disabled{opacity:.35;cursor:default}#homeBooking .time{height:46px;padding:0;white-space:nowrap}@media(max-width:420px){#homeBooking .time,#homeBooking .part{font-size:14px;padding:0;letter-spacing:-.02em}}
#homeBooking .day[aria-pressed=true],#homeBooking .part[aria-pressed=true]{background:var(--n);color:#fff}#homeBooking .time[aria-pressed=true]{background:var(--r);color:#fff}
#homeBooking .go{display:flex;align-items:center;justify-content:center;width:100%;min-height:52px;border-radius:99px;background:var(--r);color:#fff;font-weight:700;font-size:17px;text-decoration:none;margin-top:14px;box-shadow:0 12px 28px rgba(210,38,48,.25)}#homeBooking .go:disabled{opacity:.5;cursor:default}
#homeBooking .fine{font-size:13px;text-align:center;margin-top:10px}#homeBooking .fine a{color:inherit;text-decoration:underline}#homeBooking .err{color:var(--r);font-weight:600}`;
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

  function booked(box, r) {
    const d = new Date(r.booked);
    const h = make('h2', r.completed ? 'We already spoke.' : r.already ? "You're already booked." : "You're booked."); h.tabIndex = -1;
    box.replaceChildren(h, make('p', when(d), 'sub'), make('p', r.completed ? 'Your call with us is complete.' : `${r.ready ? 'Doug' : 'A DPA specialist'} will call you at the number you gave us.`));
    const card = make('div', '', 'card');
    if (r.ready) {
      const a = make('a', 'Start my application', 'go'); a.href = r.application;
      card.append(make('h3', 'Get a head start'), make('p', r.completed ? 'Your next step is your application.' : 'Start your application before we talk.'), a);
    } else card.append(make('h3', 'Check your email'), make('p', 'Your personal plan is on its way.'));
    box.append(card); h.focus({ preventScroll: true });
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function schedule(box, who, first) {
    let days, week = 0, day, period, slot, busy = false;
    const area = make('div'), note = make('p', '', 'err'), go = make('button', 'Book my call', 'go');
    note.setAttribute('role', 'alert'); go.type = 'button';
    const all = Array.from({ length: 35 }, (_, i) => { const t = new Date(keyOf(new Date()) + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + i); return t.toISOString().slice(0, 10); });
    const utc = (k, o) => part(o, 'UTC').format(new Date(k + 'T12:00:00Z'));
    function load(slots) {
      days = {}; slots.map((s) => new Date(s)).forEach((d) => (days[keyOf(d)] ||= []).push(d));
      if (!days[day]) day = all.find((k) => days[k]); slot = null; week = Math.max(0, Math.floor(all.indexOf(day) / 7)); draw();
    }
    function draw() {
      area.replaceChildren(); go.disabled = !slot || busy;
      if (!day) { area.append(make('p', 'No open times right now. Call us at (833) 302-8953.')); go.hidden = true; return; }
      go.hidden = false;
      const shown = all.slice(week * 7, week * 7 + 7), later = all.slice(week * 7 + 7).some((k) => days[k]);
      const head = make('div', '', 'head'); head.append(make('b', utc(shown[0], { month: 'short', day: 'numeric' }) + ' – ' + utc(shown[6], { month: 'short', day: 'numeric' })));
      const move = (label, to) => { const b = make('button', label, 'move'); b.type = 'button'; b.onclick = () => { week = to; const k = all.slice(week * 7, week * 7 + 7).find((x) => days[x]); if (k) { day = k; slot = null; } draw(); }; return b; };
      const nav = make('span'); if (week) nav.append(move('‹ Back', week - 1), '\u00a0\u00a0\u00a0'); if (later) nav.append(move('More dates ›', week + 1)); head.append(nav);
      const row = make('div', '', 'week');
      for (const k of shown) { const b = pick('day', k === day, () => { day = k; slot = null; draw(); }, !days[k]); b.append(make('small', utc(k, { weekday: 'short' })), make('b', utc(k, { day: 'numeric' })), make('small', utc(k, { month: 'short' }))); row.append(b); }
      const inside = (d, p) => hour(d) >= p[1] && hour(d) < p[2], open = PARTS.filter((p) => days[day].some((d) => inside(d, p)));
      if (!open.includes(period)) period = open[0];
      area.append(head, row);
      if (open.length > 1) { const bar = make('div', '', 'parts'); for (const p of PARTS) { const b = pick('part', p === period, () => { period = p; slot = null; draw(); }, !open.includes(p)); b.textContent = p[0]; bar.append(b); } area.append(bar); }
      const list = make('div', '', 'times');
      for (const d of days[day].filter((x) => inside(x, period))) { const b = pick('time', d.toISOString() === slot, () => { slot = d.toISOString(); note.textContent = ''; draw(); }); b.textContent = time(d); list.append(b); }
      area.append(list);
    }
    go.onclick = async () => {
      if (!slot || busy) return;
      busy = true; go.disabled = true; go.textContent = 'Booking…'; note.textContent = '';
      try { booked(box, await call(who, 'book', { slot })); return; }
      catch (e) {
        note.textContent = e.message;
        if (e.status === 409) try { const again = await call(who, 'slots'); if (again.booked) return booked(box, { ...again, already: true }); load(again.slots); } catch { /* keep the message */ }
      }
      busy = false; go.textContent = 'Book my call'; go.disabled = !slot;
    };
    const score = make('div', '', 'score'); score.append(make('span', 'Your readiness score'), make('b', first.score + '%'));
    const bar = make('div', '', 'bar'), fill = make('i'); fill.style.width = first.score + '%'; bar.append(fill);
    const card = make('div', '', 'card'), fine = make('p', 'By tapping Book my call, you agree to our ', 'fine'), terms = make('a', 'Terms');
    terms.href = '/terms/'; terms.target = '_blank'; terms.rel = 'noopener'; fine.append(terms, '.');
    card.append(make('h3', 'Pick your call time'), make('p', `Free, ${first.minutes} minutes, by phone. Times are Eastern.`), area, note, go, fine);
    box.replaceChildren(score, bar, make('h2', first.ready ? "You're DPA ready." : "You're closer than you think."),
      make('p', first.ready ? 'Your next step is a quick call.' : "Let's go over what's left on a quick call.", 'sub'), card);
    load(first.slots);
  }

  window.DpaHomeBooking = {
    // Returns false when booking can't load, so the page falls back to its original results screen.
    async open(who) {
      const box = document.getElementById('homeBooking'); if (!box) return false;
      try {
        const first = await call(who, 'slots');
        if (!document.getElementById('homeBookingCss')) { const s = make('style', css); s.id = 'homeBookingCss'; document.head.append(s); }
        box.hidden = false;
        if (first.booked) booked(box, { ...first, already: true }); else schedule(box, who, first);
        return true;
      } catch (e) { console.warn('Homepage booking unavailable', e.message); return false; }
    },
  };
})();
