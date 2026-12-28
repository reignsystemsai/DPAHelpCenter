// Lender Ready: PREPHUB Steps 5 and 6 (documents and fees) for every 100% DPA Ready buyer.
// The answers come from manager_prephub_files, the same rules the client's page and MortgageLeve use.
export const clientFiles = ({ H, btn, ring, opened, pull }) => {
  let person = null;
  const day = v => v ? new Date(v).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : '';
  const stepDone = (f, s) => f.items.filter(i => i.step === s).every(i => i.done);
  const detail = (x, redraw) => {
    const box = H('div', 'cf-d'), side = (s, t) => H('div', '', H('h4', '', 'Step ' + s + ': ' + t), ...x.f.items.filter(i => i.step === s).map(i => {
      const said = i.done ? [i.k === 'proof' || i.note ? i.note : 'Uploaded', day(i.at)].filter(Boolean).join(' · ') : i.stale ? i.note + '. Asked for new ones.' : i.note || 'Missing';
      return H('p', i.done ? '' : 'no', H('span', '', i.done ? '✓' : '○'), H('span', '', i.label), H('em', '', said));
    }));
    box.append(side(5, 'Documents'), side(6, 'Savings & fees'));
    box.lastChild.append(H('p', x.f.wire ? '' : 'no', H('span', '', x.f.wire ? '✓' : '○'), H('span', '', 'Wire statement'), H('em', '', x.f.wire ? 'Uploaded · ' + day(x.f.wire) : 'After the wire is sent')));
    const pay = v => v == null ? 'not entered' : '$' + Number(v).toLocaleString('en-US') + ' a month';
    (x.f.income || []).forEach(i => box.append(H('div', 'cf-w', H('span', '', H('strong', '', (i.name || 'Buyer') + ', 1099 income (client’s estimate): '), 'tax returns ' + pay(i.tax) + ' · bank statements ' + pay(i.bank) + (i.bank != null && i.months < 12 ? ', ' + i.months + ' of 12 months' : '') + (i.use ? ' · using ' + (i.use === 'bank' ? 'bank statements' : 'tax returns') : '')))));
    const rep = x.f.items.find(i => i.k === 'rep'), mine = /^Pulled/.test(rep.note || '');
    if (!rep.done || mine) {
      const b = btn('cf-b', mine ? 'Undo credit pulled' : 'I pulled their credit'), err = H('em', 'red', '');
      b.onclick = async () => { b.disabled = true; try { x.f = await pull(x.f.lead, !mine); redraw(); } catch (e) { err.textContent = e.message; b.disabled = false; } };
      box.append(H('div', 'cf-w', b, err));
    }
    return box;
  };
  return (rows, id = 'files') => {
    const list = rows.filter(x => x.f), done = list.filter(x => x.f.complete), started = list.filter(x => x.f.done > 0);
    const g = H('div', 'card gp cf' + (opened.has(id) ? ' open' : '')), pct = list.length ? Math.round(done.length / list.length * 100) : 0;
    const count = (n, t) => H('span', 'cf-n', H('b', '', n), t);
    const b = btn('', ring(pct), H('div', '', H('h3', '', 'Lender Ready'), H('p', '', list.length + (list.length === 1 ? ' person' : ' people') + ' at 100%, any date · adding documents & fees')), H('div', 'r', count(started.length, 'started'), count(done.length, 'Lender Ready')), H('span', 'ch', '⌄'));
    b.setAttribute('aria-expanded', opened.has(id));
    b.onclick = () => { const on = g.classList.toggle('open'); opened[on ? 'add' : 'delete'](id); b.setAttribute('aria-expanded', on); };
    const bd = H('div', 'bd');
    const paint = () => {
      bd.replaceChildren(H('div', 'pr hd cf-r', ...['Buyer', 'Tap to call', 'PREPHUB steps', 'File', 'Still missing'].map(q => H('span', '', q))));
      [...list].sort((p, q) => q.f.complete - p.f.complete || q.f.done / q.f.total - p.f.done / p.f.total || q.t - p.t).forEach(x => {
        const f = x.f, miss = f.items.filter(i => !i.done), dots = H('div', 'cf-s'), five = stepDone(f, 5), six = stepDone(f, 6), at = !five ? 5 : !six ? 6 : 0;
        [1, 2, 3, 4, 5, 6].forEach(n => { const d = H('i', n < 5 || (n === 5 && five) || (n === 6 && six) ? 'on' : n === at ? 'now' : '', n); d.title = 'Step ' + n; dots.append(d); });
        const name = btn('cf-name', H('strong', '', x.n), H('em', '', x.city || 'No city')), call = H('a', '', x.ph ? '(' + x.ph.slice(0, 3) + ') ' + x.ph.slice(3, 6) + '-' + x.ph.slice(6) : 'No phone');
        if (x.ph) call.href = 'tel:+1' + x.ph;
        name.setAttribute('aria-expanded', person === x.id); name.onclick = () => { person = person === x.id ? null : x.id; paint(); };
        bd.append(H('div', 'pr cf-r', name, H('div', '', call), dots, H('strong', '', f.done + '/' + f.total), H('div', 'nx' + (miss.length ? ' red' : ''), !miss.length ? (f.complete ? 'Lender Ready' + (f.sent ? '. Sent ' + day(f.sent) : '. Review the file.') : 'File is in. Not at 100% yet.') : !f.done ? 'Everything. Not started.' : miss.slice(0, 2).map(i => i.label).join(', ') + (miss.length > 2 ? ' +' + (miss.length - 2) : ''))));
        if (person === x.id) bd.append(detail(x, paint));
      });
      if (!list.length) bd.append(H('p', 'note', 'Nobody at 100% yet.'));
    };
    paint(); g.append(b, bd); return g;
  };
};
