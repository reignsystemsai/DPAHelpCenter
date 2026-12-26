// Emails and Instagram: one inbox per business address, "All emails" for everything, and Instagram on its own page.
// Mail arrives straight from the mail host (mail-ingest). Replies are written in Gmail, which still gets its own copy.
export const BOX = {
  dpa: ['DPA Help Center', 'info@ and douglas@dpahelpcenter.com'],
  ft: ['FT Homebuyers', 'info@fthomebuyers.com'],
  leadleve: ['LeadLeve', 'info@leadleve.com'],
};
export const split = (mail, box) => { const l = mail.filter(m => box === 'all' || m.box === box); return [l.filter(m => m.needs), l.filter(m => !m.needs)]; };

export function inboxes({ H, btn, rpc, ago, tm, mask }) {
  const $ = s => document.querySelector(s), badge = H('span', 'nav-count'), pane = H('div', 'card'), page = H('div', 'mbx'), ig = H('div', 'mbx'), side = {};
  let mail = [], cur = 'all', open = null, said = 'Loading emails…', drawn = '';
  badge.hidden = true;
  const when = t => { const d = new Date(t), a = ago(d); return a === 'Today' ? tm(d) : a === 'Yesterday' ? a : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }); };
  const idle = () => pane.replaceChildren(H('h3', '', 'Pick an email'), H('p', 'note', 'New emails show up here as they arrive. Automatic password and code emails stay in Gmail.'));

  function draw() {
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
    page.replaceChildren(H('div', 'bar', H('h2', '', cur === 'all' ? 'All emails' : BOX[cur][0])), H('p', 'note', cur === 'all' ? 'Every business inbox together.' : BOX[cur][1]), tabs, H('div', 'ix', list, pane));
  }

  async function read(m) {
    open = m.id; draw(); pane.replaceChildren(H('h3', '', m.subject), H('p', 'note', 'Loading…'));
    if (matchMedia('(max-width:760px)').matches) pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      const all = await rpc('manager_mail_thread', { p_id: m.id }); if (open !== m.id) return;
      const go = H('a', '', 'Reply in Gmail'); go.href = 'https://mail.google.com/mail/u/0/#search/' + encodeURIComponent('rfc822msgid:' + String((all || []).at(-1)?.mid || '').replace(/[<>]/g, '')); go.target = '_blank'; go.rel = 'noopener';
      const bar = H('div', 'em-do', go);
      if (m.needs) { const done = btn('', 'Mark handled'); done.onclick = async () => { done.disabled = true; try { await rpc('manager_mail_handled', { p_id: m.id }); done.remove(); await refresh(); } catch { done.disabled = false; done.textContent = 'Try again'; } }; bar.append(done); }
      pane.replaceChildren(H('h3', '', m.subject), bar, ...(all || []).slice().reverse().map(q => {
        const body = H('div'); mask(q.body).forEach((l, i) => { if (i) body.append('\n'); body.append(l === null ? H('b', '', '•••• hidden') : l); });
        return H('div', 'em-m', H('strong', '', q.mine ? 'You' : q.name || q.email), H('p', '', (q.mine ? '' : q.email + ' · ') + new Date(q.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + (q.files?.length ? ' · Attached: ' + q.files.join(', ') : '')), body);
      }));
    } catch (e) { if (open === m.id) pane.replaceChildren(H('h3', '', m.subject), H('p', 'note bad', e.message)); }
  }

  async function refresh() {
    try { mail = await rpc('manager_mail') || []; said = ''; } catch (e) { said = 'Emails could not load: ' + e.message; }
    const n = split(mail, 'all')[0].length, now = said + JSON.stringify(mail); badge.textContent = n; badge.hidden = !n;
    if (now !== drawn) { drawn = now; draw(); }
  }

  async function instagram() {
    const list = H('div', 'ixl'), talk = H('div', 'card', H('h3', '', 'Pick a conversation'));
    const r = await supabaseClient.from('ig_dm_conversations').select('id,ig_username,last_dm_at').order('last_dm_at', { ascending: false }).limit(200);
    (r.data || []).forEach(t => {
      const name = t.ig_username ? '@' + t.ig_username : 'Instagram lead', b = btn('', name, H('em', '', t.last_dm_at ? when(t.last_dm_at) : ''));
      b.onclick = async () => {
        list.querySelectorAll('.on').forEach(q => q.classList.remove('on')); b.classList.add('on');
        const m = await supabaseClient.from('ig_dm_messages').select('direction,body').eq('conversation_id', t.id).order('occurred_at');
        if (!b.classList.contains('on')) return;
        talk.replaceChildren(H('h3', '', name), ...(m.data || []).map(q => H('div', 'ms' + (/^out/i.test(q.direction) ? ' o' : ''), q.body || '')));
        if (m.error) talk.append(H('p', 'note bad', m.error.message));
      };
      list.append(b);
    });
    if (!list.children.length) list.append(H('p', 'note', r.error ? r.error.message : 'No Instagram messages to show.'));
    ig.replaceChildren(H('div', 'bar', H('h2', '', 'Instagram')), H('div', 'ix', list, talk));
  }

  // Menu order: Emails with its inboxes under it, then Texts, then Instagram.
  function build(mk, texts) {
    const all = mk('emails', 'Emails', 'Emails', 'Every business inbox together.'), show = all.onclick, subs = H('div'); subs.id = 'mbMail';
    const pick = k => { cur = k; open = null; idle(); draw(); };
    all.append(badge); side.all = all; all.onclick = () => { show(); pick('all'); };
    for (const k in BOX) {
      const b = btn('nav-btn', BOX[k][0]); b.id = 'nav-emails-' + k; side[k] = b; subs.append(b);
      b.onclick = () => { show(); all.classList.remove('active'); b.classList.add('active'); $('#topTitle').textContent = BOX[k][0] + ' emails'; $('#topSub').textContent = BOX[k][1]; pick(k); };
    }
    const insta = mk('instagram', 'Instagram', 'Instagram', 'Instagram messages only.'), showIg = insta.onclick; insta.onclick = () => { showIg(); instagram(); };
    $('#view-emails').append(page); $('#view-instagram').append(ig); idle(); draw();
    return [all, subs, texts, insta];
  }
  return { build, refresh };
}
