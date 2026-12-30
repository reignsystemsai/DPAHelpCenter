// Emails: one inbox per business address, and "All emails" for everything.
// Mail arrives straight from the mail host (mail-ingest). DPA Help Center emails are written and answered right here, from info@dpahelpcenter.com (manager-mail).
// The other inboxes are still answered in Gmail.
export const BOX = {
  dpa: ['DPA Help Center', 'info@ and douglas@dpahelpcenter.com'],
  ft: ['FT Homebuyers', 'info@fthomebuyers.com'],
  leadleve: ['LeadLeve', 'info@leadleve.com'],
};
export const split = (mail, box) => { const l = mail.filter(m => box === 'all' || m.box === box); return [l.filter(m => m.needs), l.filter(m => !m.needs)]; };

export function inboxes({ H, btn, rpc, ago, tm, mask, post }) {
  const $ = s => document.querySelector(s), badge = H('span', 'nav-count'), pane = H('div', 'card'), page = H('div', 'mbx'), side = {};
  let mail = [], cur = 'all', open = null, said = 'Loading emails…', drawn = '';
  badge.hidden = true;
  const when = t => { const d = new Date(t), a = ago(d); return a === 'Today' ? tm(d) : a === 'Yesterday' ? a : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }); };
  const idle = () => pane.replaceChildren(H('h3', '', 'Pick an email'), H('p', 'note', 'New emails show up here as they arrive. Automatic password and code emails stay in Gmail.'));

  function draw() {
    const at = pane.contains(document.activeElement) ? document.activeElement : null; // keep typing through a refresh
    const tabs = H('div', 'em-tabs'), list = H('div', 'ixl');
    [['all', 'All emails'], ...Object.entries(BOX).map(([k, v]) => [k, v[0]])].forEach(([k, l]) => {
      const n = split(mail, k)[0].length, b = btn(k === cur ? 'on' : '', l, n ? H('b', '', n) : null); b.onclick = () => side[k].click(); tabs.append(b);
    });
    const row = m => {
      const b = btn('em-r' + (m.needs ? ' need' : '') + (m.id === open ? ' on' : ''), H('strong', '', m.from), H('span', '', m.subject), H('em', '', (cur === 'all' ? BOX[m.box][0] + ' · ' : '') + when(m.at)));
      b.onclick = () => read(m); return b;
    };
    const [need, rest] = split(mail, cur);
    if (need.length) list.append(H('div', 'em-h', 'Needs reply'), ...need.map(row));
    if (rest.length) list.append(H('div', 'em-h', 'Everything else'), ...rest.map(row));
    if (!need.length && !rest.length) list.append(H('p', 'note', said || 'No emails yet.'));
    const fresh = btn('em-new', 'New email'); fresh.onclick = compose;
    page.replaceChildren(H('div', 'bar', H('h2', '', cur === 'all' ? 'All emails' : BOX[cur][0]), fresh), H('p', 'note', cur === 'all' ? 'Every business inbox together.' : BOX[cur][1]), tabs, H('div', 'ix', list, pane));
    at?.focus({ preventScroll: true });
  }

  // One writing box for replies and new emails. It stays filled in until the email has really gone out.
  function writer(label, extra, ready) {
    const box = H('textarea'), go = btn('em-send', 'Send'), note = H('p', 'note'), id = crypto.randomUUID();
    box.rows = 8; box.placeholder = 'Write your message'; box.setAttribute('aria-label', 'Message'); note.setAttribute('role', 'status');
    go.onclick = async () => {
      const body = ready(); if (!body) { note.className = 'note bad'; note.textContent = 'Add an email address and a subject.'; return; }
      if (!box.value.trim()) { note.className = 'note bad'; note.textContent = 'Write a message first.'; box.focus(); return; }
      go.disabled = true; go.textContent = 'Sending…'; note.className = 'note'; note.textContent = '';
      try {
        const sent = await post({ ...body, request_id: id, text: box.value });
        await refresh(); const m = mail.find(x => x.id === sent.thread);
        if (m) await read(m); else pane.replaceChildren(H('h3', '', 'Sent'), H('p', 'note', 'Sent to ' + sent.to + ' from info@dpahelpcenter.com.'));
      } catch (e) { go.disabled = false; go.textContent = 'Send'; note.className = 'note bad'; note.textContent = e.message; }
    };
    return H('div', 'em-w', H('p', 'em-from', label), ...extra, box, H('div', 'em-do', go), note, H('p', 'note', 'Your company signature is added automatically.'));
  }
  const field = (name, type) => { const i = H('input'); i.type = type; i.placeholder = name; i.setAttribute('aria-label', name); i.autocomplete = 'off'; return i; };
  function compose() {
    open = null; draw(); const to = field('To', 'email'), subject = field('Subject', 'text');
    pane.replaceChildren(H('h3', '', 'New email'), writer('From info@dpahelpcenter.com', [to, subject], () => to.value.trim() && to.checkValidity() && subject.value.trim() ? { to: to.value.trim(), subject: subject.value.trim() } : null));
    if (matchMedia('(max-width:760px)').matches) pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
    to.focus({ preventScroll: true });
  }

  async function read(m) {
    open = m.id; draw(); pane.replaceChildren(H('h3', '', m.subject), H('p', 'note', 'Loading…'));
    if (matchMedia('(max-width:760px)').matches) pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      const all = await rpc('manager_mail_thread', { p_id: m.id }); if (open !== m.id) return;
      const here = m.box === 'dpa', last = (all || []).filter(q => !q.mine).at(-1);
      let go;
      if (here) { go = btn('', 'Reply'); go.onclick = () => { go.hidden = true; const w = writer('From info@dpahelpcenter.com to ' + (last?.email || m.from), [], () => ({ thread: m.id })); bar.after(w); w.querySelector('textarea').focus(); }; go.className = 'em-send'; go.hidden = !last?.email; }
      else { go = H('a', '', 'Reply in Gmail'); go.href = 'https://mail.google.com/mail/u/0/#search/' + encodeURIComponent('rfc822msgid:' + String((all || []).at(-1)?.mid || '').replace(/[<>]/g, '')); go.target = '_blank'; go.rel = 'noopener'; }
      const bar = H('div', 'em-do', go);
      if (m.needs) { const done = btn('', 'Mark handled'); done.onclick = async () => { done.disabled = true; try { await rpc('manager_mail_handled', { p_id: m.id }); done.remove(); await refresh(); } catch { done.disabled = false; done.textContent = 'Try again'; } }; bar.append(done); }
      pane.replaceChildren(H('h3', '', m.subject), bar, ...(all || []).slice().reverse().map(q => {
        const body = H('div'); mask(q.body).forEach((l, i) => { if (i) body.append('\n'); body.append(l === null ? H('b', '', '•••• hidden') : l); });
        return H('div', 'em-m', H('strong', '', q.mine ? 'DPA Help Center' : q.name || q.email), H('p', '', (q.mine ? '' : q.email + ' · ') + new Date(q.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + (q.files?.length ? ' · Attached: ' + q.files.join(', ') : '')), body);
      }));
    } catch (e) { if (open === m.id) pane.replaceChildren(H('h3', '', m.subject), H('p', 'note bad', e.message)); }
  }

  async function refresh() {
    try { mail = await rpc('manager_mail') || []; said = ''; } catch (e) { said = 'Emails could not load: ' + e.message; }
    const n = split(mail, 'all')[0].length, now = said + JSON.stringify(mail); badge.textContent = n; badge.hidden = !n;
    if (now !== drawn) { drawn = now; draw(); }
  }

  // Menu order: Emails with its inboxes under it, then Texts.
  function build(mk, texts) {
    const all = mk('emails', 'Emails', 'Emails', 'Every business inbox together.'), show = all.onclick, subs = H('div'); subs.id = 'mbMail';
    const pick = k => { cur = k; open = null; idle(); draw(); };
    all.append(badge); side.all = all; all.onclick = () => { show(); pick('all'); };
    for (const k in BOX) {
      const b = btn('nav-btn', BOX[k][0]); b.id = 'nav-emails-' + k; side[k] = b; subs.append(b);
      b.onclick = () => { show(); all.classList.remove('active'); b.classList.add('active'); $('#topTitle').textContent = BOX[k][0] + ' emails'; $('#topSub').textContent = BOX[k][1]; pick(k); };
    }
    $('#view-emails').append(page); idle(); draw();
    return [all, subs, texts];
  }
  return { build, refresh };
}
