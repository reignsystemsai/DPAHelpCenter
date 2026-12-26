// People who tapped YES, I WANT HELP and left before their results.
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.forEach(x => x != null && e.append(x)); return e; };
export const STOPPED = { credit: 'Credit score', income: 'Household income', job: 'Job history', taxes: 'Tax returns' };
export const digits = v => String(v || '').replace(/\D/g, '').slice(-10);
const SENT = { text: 'Text', email: 'Email', email_next_day: 'Second email', call: 'Daisy called' }, ENDED = { voicemail: 'left a voicemail', not_interested: 'not buying now', stopped: 'asked us to stop', wrong_person: 'wrong person' };
export function followUp(l, ago) {
  if (!l) return 'Not yet';
  if (l.status === 'failed') return SENT[l.kind].replace('called', 'call') + ' did not go out';
  const end = l.kind !== 'call' ? '' : l.status === 'no_answer' ? ', no answer' : ENDED[l.outcome] ? ', ' + ENDED[l.outcome] : '';
  return SENT[l.kind] + end + ' · ' + ago(new Date(l.at));
}
export function formStarted(list, ago) {
  const head = H('div', 'fs-l hd', ...['Name', 'Phone', 'Email', 'City', 'Stopped at', 'When', 'Calls and texts', 'Last follow-up'].map(t => H('span', '', t)));
  const line = p => {
    const d = digits(p.phone), tel = H('a', '', '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6)), mail = H('a', '', p.email);
    tel.href = 'tel:+1' + d; mail.href = 'mailto:' + p.email;
    return H('div', 'fs-l', H('strong', '', p.name || 'No name'), tel, mail, H('div', '', p.city || '—'), H('div', '', STOPPED[p.step] || '—'), H('div', '', ago(new Date(p.at))), H('div', p.ok ? 'fs-ok' : '', p.ok ? 'Said yes' : 'Didn’t turn it on'), H('div', '', followUp(p.last, ago), (p.last?.notes || []).length ? H('p', 'fs-n', 'Daisy’s note: ' + p.last.notes.join(' ')) : null));
  };
  return H('div', 'bc', list.length ? H('div', 'bc-w', head, ...list.map(line)) : H('p', 'note', 'Everyone who started has finished.'));
}
