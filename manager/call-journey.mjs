// The call journey: each track top to bottom, and the call Daisy makes wherever someone stalls.
import { JOURNEY, RHYTHM, RULES } from './call-journey-scripts.mjs?v=101';
import { GOALS, SPANS, range, score, callList } from './call-journey-goals.mjs?v=4';
const H = (tag, cls, ...kids) => { const el = document.createElement(tag); if (cls) el.className = cls; el.append(...kids.filter(k => k != null)); return el; };
const KEY = 'dpa-call-journey-draft';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const draft = read();
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(draft)); return true; } catch { return false; } };
const row = (host, ...kids) => {
  const b = H('button', 'cj-b', ...kids); b.type = 'button'; b.setAttribute('aria-expanded', 'false');
  b.onclick = () => b.setAttribute('aria-expanded', host.classList.toggle('on')); return b;
};
const PACE = Object.fromEntries(RHYTHM.map(r => [r.id, r]));
const call = (c, track) => {
  const li = H('li', 'cj-c'), note = H('span', '', ''), undo = H('button', '', 'Undo my changes'); undo.type = 'button';
  const boxes = [], mark = () => { undo.hidden = !boxes.some(b => b.id in draft); };
  const box = (id, text, label) => {
    const el = H('div', '', draft[id] ?? text); el.contentEditable = 'plaintext-only'; el.setAttribute('role', 'textbox'); el.setAttribute('aria-multiline', 'true'); el.setAttribute('aria-label', label); el.spellcheck = true;
    el.oninput = () => { const v = el.textContent; if (v === text) delete draft[id]; else draft[id] = v; note.textContent = keep() ? 'Your wording is kept in this browser.' : 'This browser can’t keep changes.'; mark(); };
    boxes.push({ id, el, text }); return el;
  };
  undo.onclick = () => { for (const b of boxes) { delete draft[b.id]; b.el.textContent = b.text; } keep(); note.textContent = 'Back to the original wording.'; mark(); };
  const fact = (k, v) => H('div', '', H('span', '', k), v);
  li.append(H('i', 'cj-n', c.id), row(li, H('span', '', H('strong', '', c.stop), H('em', '', c.when)), H('small', 'cj-at', 'Goal ' + c.g + ' · ' + GOALS[track].list[c.g - 1].n)),
    H('div', 'cj-d', H('div', 'cj-who'), H('div', 'cj-f', fact('Gets them to', c.goal), fact('Next step', c.next), fact('Rhythm', PACE[c.pace].name)),
      H('div', '', H('span', 'cj-l', 'Daisy says'), box(c.id + '.say', c.say, c.stop + ': Daisy says')),
      H('div', '', H('span', 'cj-l', 'If they say'), ...c.hear.map(([k, v], i) => H('div', 'cj-r', H('b', '', k), box(c.id + '.' + i, v, c.stop + ': reply to ' + k)))),
      H('div', '', H('span', 'cj-l', 'Voicemail'), box(c.id + '.vm', c.vm.replace(/\s+/g, ' '), c.stop + ': voicemail')),
      H('div', 'cj-s', note, undo)));
  li.querySelector('.cj-n').style.fontStyle = 'normal'; li.dataset.goal = c.g; li.dataset.call = c.id; mark(); return li;
};
const span = H('select', 'cj-when', ...SPANS.map(([v, t]) => { const o = H('option', '', t); o.value = v; return o; }));
span.value = '29'; span.setAttribute('aria-label', 'Which days to show'); span.onchange = () => { window.mbDays?.(label()); count(); };
// One choice of days for the whole Manager: changing it here changes it on every page, and the other way round.
const label = () => SPANS.find(q => q[0] === span.value)[1];
const root = H('section', 'cj', H('div', 'cj-h', H('h3', '', 'Call journey'), H('em', '', 'The goals on each track, and the call for each place someone can stall'), span));
const beat = H('div', 'cj-t');
beat.append(row(beat, H('strong', '', 'The rhythm'), H('em', '', 'How fast and how often we reach out'), H('small', '', RHYTHM.length + ' speeds')),
  H('div', 'cj-road cj-beat', ...RHYTHM.map(r => H('div', '', H('strong', '', r.name), H('em', '', r.note),
    H('ol', '', ...r.steps.map(([t, what]) => H('li', /call/i.test(what) ? 'c' : '', H('i'), H('b', '', what), H('span', '', t)))))),
    H('ul', '', ...RULES.map(x => H('li', '', x)))));
root.append(beat);
const shown = [], subs = H('div', 'cj-subs'); // every track sits under New lead
for (const t of JOURNEY) {
  const card = H('div', 'cj-t');
  const stall = H('small', '', t.calls.length + ' calls'), goals = H('ol', 'cj-goals', ...GOALS[t.id].list.map((g, i) => H('li', '', H('i', '', i + 1), H('strong', '', g.n))));
  card.append(row(card, H('strong', '', t.name), H('em', '', t.note), stall), H('div', 'cj-road', goals), H('ol', 'cj-road', ...t.calls.map(c => call(c, t.id))));
  (t.id === 'start' ? root : subs).append(card); shown.push({ t, card, stall, goals });
}
root.append(subs);
const some = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
const days = ms => { const d = Math.floor(ms / 864e5); return d < 1 ? 'Less than a day' : some(d, 'day'); };
const phone = ph => { if (!ph) return ''; const a = H('a', '', '(' + ph.slice(0, 3) + ') ' + ph.slice(3, 6) + '-' + ph.slice(6)); a.href = 'tel:+1' + ph; return a; };
const DUE = { call: 'call', sms: 'text', email: 'email' };
const person = (p, now) => {
  const tags = p.first ? [p.waiting ? 'They replied, no answer from us' : '', p.missed ? 'Booked a call, no result saved' : '', p.x.nx ? 'Call booked ' + p.x.nx.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '', p.x.stop ? 'Asked us to stop texting' : ''].filter(Boolean) : ['Worked on ' + p.main + ' first'];
  const due = p.due.map(k => DUE[k]).join(' + ');
  return H('div', 'cj-p', H('b', '', p.x.n, phone(p.x.ph)), H('span', '', days(now - p.from) + ' here · ' + some(p.sent.call, 'call') + ', ' + some(p.sent.sms, 'text') + ', ' + some(p.sent.email, 'email') + ' since' + (tags.length ? ' · ' + tags.join(' · ') : '')), H('em', due ? 'red' : '', due ? due[0].toUpperCase() + due.slice(1) + ' due' : p.first ? 'On schedule' : ''));
};
function count() {
  const people = window.mbPeople?.(); if (!people) return;
  const day = window.mbDays?.(); if (day) span.value = SPANS.find(q => q[1] === day)[0];
  const [from, to] = range(span.value), now = Date.now(), asked = window.mbAsked?.() || [];
  for (const { t, card, stall, goals } of shown) {
    const s = score(t.id, people, from, to);
    goals.replaceChildren(...s.goals.map((g, i) => {
      const li = H('li', g === s.worst ? 'red' : '', H('i', '', i + 1), H('strong', '', g.n));
      if (g.uncounted) li.append(H('em', '', 'Not counted yet'));
      else if (g.all) li.append(H('b', '', g.reached), H('em', '', 'in the DPA Department'), H('u', '', g.fresh + ' new ' + (span.value === '0' ? 'today' : span.value === '1' ? 'yesterday' : 'in ' + label())));
      else li.append(H('b', '', g.reached), H('em', '', 'of ' + g.of + (g.of ? ' · ' + Math.round(g.reached / g.of * 100) + '%' : '')), H('u', '', g.yet && g.waiting ? g.waiting + ' ' + g.yet : g.stalled ? g.stalled + ' stalled' : g.waiting ? g.waiting + ' on the way' : 'No one waiting'), g.yet && g.stalled ? H('span', '', g.stalled + ' stalled') : '', g.also?.[0] ? H('span', '', g.also.join(' ')) : '', g.archived ? H('span', '', g.archived + ' archived here') : '', g.skipped ? H('span', '', g.skipped + ' went on without it') : '',
        H('span', '', some(g.sent.call, 'call') + ', ' + some(g.sent.sms, 'text') + ', ' + some(g.sent.email, 'email')), H('span', '', g.helped + ' got there after we reached out'));
      return li;
    }));
    stall.textContent = !s.total ? 'No one here' : s.worst ? s.worst.stalled + ' stalled at ' + s.worst.n : 'No one stalled'; stall.className = s.worst ? 'red' : '';
    const lists = callList(t.id, t.calls, RHYTHM, people, now);
    card.querySelectorAll('.cj-c').forEach(li => {
      const id = li.dataset.call, list = lists[id], more = id === 'D2' ? asked : [], n = list.length + more.length, due = list.filter(p => p.due.includes('call')).length + more.length, at = li.querySelector('.cj-at');
      at.textContent = n ? n + ' here now' + (due ? ' · ' + due + (due === 1 ? ' needs a call' : ' need a call') : '') : 'No one here'; at.classList.toggle('red', due > 0);
      li.querySelector('.cj-who').replaceChildren(H('span', 'cj-l', n ? 'Here right now' : 'No one is at this spot right now'), ...list.map(p => person(p, now)), ...more.map(a => H('div', 'cj-p', H('b', '', a.n || 'No name', phone(a.ph)), H('span', '', days(now - a.t) + ' here · never became a lead'), H('em', 'red', 'Call due'))));
    });
  }
}
window.addEventListener('mb-people', count);
document.querySelector('#callScriptLibrary')?.before(root);
count();
