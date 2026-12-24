// The call journey: each track top to bottom, and the call Daisy makes wherever someone stalls.
import { JOURNEY, RHYTHM, RULES } from './call-journey-scripts.mjs';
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
const call = c => {
  const li = H('li', 'cj-c'), note = H('span', '', ''), undo = H('button', '', 'Undo my changes'); undo.type = 'button';
  const boxes = [], mark = () => { undo.hidden = !boxes.some(b => b.id in draft); };
  const box = (id, text, label) => {
    const el = H('div', '', draft[id] ?? text); el.contentEditable = 'plaintext-only'; el.setAttribute('role', 'textbox'); el.setAttribute('aria-multiline', 'true'); el.setAttribute('aria-label', label); el.spellcheck = true;
    el.oninput = () => { const v = el.textContent; if (v === text) delete draft[id]; else draft[id] = v; note.textContent = keep() ? 'Your wording is kept in this browser.' : 'This browser can’t keep changes.'; mark(); };
    boxes.push({ id, el, text }); return el;
  };
  undo.onclick = () => { for (const b of boxes) { delete draft[b.id]; b.el.textContent = b.text; } keep(); note.textContent = 'Back to the original wording.'; mark(); };
  const fact = (k, v) => H('div', '', H('span', '', k), v);
  li.append(H('i', 'cj-n', c.id), row(li, H('span', '', H('strong', '', c.stop), H('em', '', c.when)), H('small', '', c.from ? 'From your credit journey' : 'New')),
    H('div', 'cj-d', H('div', 'cj-f', fact('Gets them to', c.goal), fact('Next step', c.next), fact('Rhythm', PACE[c.pace].name)),
      H('div', '', H('span', 'cj-l', 'Daisy says'), box(c.id + '.say', c.say, c.stop + ': Daisy says')),
      H('div', '', H('span', 'cj-l', 'If they say'), ...c.hear.map(([k, v], i) => H('div', 'cj-r', H('b', '', k), box(c.id + '.' + i, v, c.stop + ': reply to ' + k)))),
      H('div', '', H('span', 'cj-l', 'Voicemail'), box(c.id + '.vm', c.vm.replace(/\s+/g, ' '), c.stop + ': voicemail')),
      H('div', 'cj-s', note, undo)));
  li.querySelector('.cj-n').style.fontStyle = 'normal'; mark(); return li;
};
const root = H('section', 'cj', H('div', 'cj-h', H('h3', '', 'Call journey'), H('em', '', 'The call Daisy makes at each place someone can stall')));
const beat = H('div', 'cj-t');
beat.append(row(beat, H('strong', '', 'The rhythm'), H('em', '', 'How fast and how often we reach out'), H('small', '', RHYTHM.length + ' speeds')),
  H('div', 'cj-road cj-beat', ...RHYTHM.map(r => H('div', '', H('strong', '', r.name), H('em', '', r.note),
    H('ol', '', ...r.steps.map(([t, what]) => H('li', /call/i.test(what) ? 'c' : '', H('i'), H('b', '', what), H('span', '', t)))))),
    H('ul', '', ...RULES.map(x => H('li', '', x)))));
root.append(beat);
for (const t of JOURNEY) {
  const card = H('div', 'cj-t');
  card.append(row(card, H('strong', '', t.name), H('em', '', t.note), H('small', '', t.calls.length + ' calls')), H('ol', 'cj-road', ...t.calls.map(call)));
  root.append(card);
}
document.querySelector('#callScriptLibrary')?.before(root);
