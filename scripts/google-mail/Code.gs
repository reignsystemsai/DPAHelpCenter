// Copies mail sent to the business addresses into the DPA Help Center Manager. Read only: it never sends, changes or deletes mail.
// Everything else in this Gmail is never searched. Automatic password and one-time-code emails are left where they are.
const URL_ = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/mail-ingest';
const BOXES = [
  ['ft', ['info@fthomebuyers.com']],
  ['leadleve', ['info@leadleve.com']],
  ['dpa', ['info@dpahelpcenter.com', 'douglas@dpahelpcenter.com', 'help@dpahelpcenter.com']]
];
const ALL = BOXES.flatMap(b => b[1]);
const QUERY = '{' + ALL.map(a => 'to:' + a + ' cc:' + a + ' deliveredto:' + a).join(' ') + '}';
const OURS = /@(?:[\w-]+\.)*(?:dpahelpcenter|leadleve|fthomebuyers)\.com$/i;
const ROBOT = /(?:no-?_?reply|do-?not-?reply|notifications?|mailer|daemon|alerts?|newsletter|updates?|voicemail)[^@]*@|@(?:[\w-]+\.)*docusign\.net$/i;
const SECRET = /\b(?:verification|access|security|log-?in|sign-?in|authentication|one-?time|temporary)\s+(?:pass)?(?:code|word)\b|\bpassword\b|\bpasscode\b|\byour code is\b/i;

function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create();
  sync();
}

function sync() {
  const store = PropertiesService.getScriptProperties(), first = !store.getProperty('loaded');
  const ids = []; let page;
  do {
    const r = Gmail.Users.Threads.list('me', { q: QUERY + (first ? '' : ' newer_than:2d'), maxResults: 100, pageToken: page });
    (r.threads || []).forEach(t => ids.push(t.id)); page = r.nextPageToken;
  } while (page && ids.length < 500);
  let saved = 0, left = 0;
  for (let i = 0; i < ids.length; i += 10) {
    const some = ids.slice(i, i + 10).map(id => { try { return read(id); } catch (e) { console.warn('Skipped ' + id + ': ' + e.message); return null; } }).filter(t => t || (left++, false));
    if (!some.length) continue;
    const r = UrlFetchApp.fetch(URL_, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getIdentityToken() }, payload: JSON.stringify({ threads: some }) });
    if (r.getResponseCode() !== 200) throw new Error('Manager answered ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200));
    saved += some.length;
  }
  store.setProperty('loaded', 'yes');
  console.log('Copied ' + saved + ', left in Gmail ' + left);
}

function read(id) {
  const t = Gmail.Users.Threads.get('me', id, { format: 'full' });
  const ms = (t.messages || []).filter(m => !(m.labelIds || []).some(l => l === 'DRAFT' || l === 'TRASH' || l === 'SPAM'));
  if (!ms.length) return null;
  const heads = ms.map(m => Object.fromEntries((m.payload.headers || []).map(h => [h.name.toLowerCase(), h.value])));
  const sentTo = heads.map(h => [h.to, h.cc, h['delivered-to'], h['x-forwarded-to']].join(' ')).join(' ').toLowerCase();
  const box = (BOXES.find(b => b[1].some(a => sentTo.includes(a))) || [])[0];
  if (!box) return null;
  const out = ms.map((m, i) => {
    const who = person(heads[i].from), mine = (m.labelIds || []).includes('SENT');
    return { name: who.name, email: who.email, at: new Date(Number(m.internalDate)).toISOString(), mine: mine, files: files(m.payload), body: words(m.payload).slice(0, 20000),
      robot: !mine && (ROBOT.test(who.email) || OURS.test(who.email) || !!heads[i]['list-unsubscribe'] || /bulk|list/i.test(heads[i].precedence || '') || /^auto-(?:generated|replied)/i.test(heads[i]['auto-submitted'] || '')) };
  });
  if (out.some(m => m.robot && SECRET.test(m.body + ' ' + (heads[0].subject || '')))) return null;
  const last = out[out.length - 1], from = out.slice().reverse().find(m => !m.mine) || last;
  return { id: id, box: box, from_name: from.name, from_email: from.email, subject: heads[0].subject || '(no subject)', last_at: last.at,
    needs: !last.mine && !last.robot && Date.now() - Date.parse(last.at) < 30 * 864e5,
    messages: out.slice(-30).map(m => ({ name: m.name, email: m.email, at: m.at, mine: m.mine, files: m.files, body: m.body })) };
}

function person(v) {
  const m = /^\s*"?(.*?)"?\s*<([^>]+)>\s*$/.exec(v || '');
  return m ? { name: m[1], email: m[2].toLowerCase() } : { name: '', email: String(v || '').trim().toLowerCase() };
}
function parts(p) { return [p].concat((p.parts || []).flatMap(parts)); }
function files(p) { return parts(p).map(q => q.filename).filter(Boolean).slice(0, 20); }
function words(p) {
  const all = parts(p).filter(q => !q.filename && q.body && q.body.data);
  const text = q => { const d = q.body.data; return Utilities.newBlob(typeof d === 'string' ? Utilities.base64DecodeWebSafe(d) : d).getDataAsString('UTF-8'); };
  const plain = all.filter(q => q.mimeType === 'text/plain').map(text).join('\n').trim();
  if (plain) return plain;
  return all.filter(q => q.mimeType === 'text/html').map(text).join('\n').replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(?:p|div|tr|h\d|li)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[\u034f\u200b-\u200f\u00ad\ufeff]/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
