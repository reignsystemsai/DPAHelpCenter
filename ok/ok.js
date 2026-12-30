// One tap: "Yes, Daisy can call me." Opening the page is not a yes.
const $ = id => document.getElementById(id), t = location.hash.slice(1), yes = $('yes');
const ask = async action => { const r = await fetch('https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prep-call', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, t }) }), j = await r.json().catch(() => ({})); if (!r.ok) throw Error(j.error || 'Something went wrong. Please try again.'); return j; };
const when = at => { const f = o => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...o }).format(new Date(at)); return f({ weekday: 'long', month: 'long', day: 'numeric' }) + ' at ' + f({ hour: 'numeric', minute: '2-digit' }) + ' Eastern'; };
const show = k => {
  yes.hidden = k.yes; $('k').textContent = k.yes ? 'You’re all set' : k.at ? when(k.at) : 'Your call';
  $('title').textContent = k.yes ? (k.at ? 'Daisy will call you ' + when(k.at) + '.' : 'Daisy can call you.') : 'Can Daisy, our virtual assistant, make your call?';
  $('words').textContent = k.yes ? 'She’ll call from 689-268-1400. Save it as DPA Help Center so you don’t miss her.' : k.words;
};
yes.onclick = async () => { yes.disabled = true; try { show(await ask('yes')); } catch (e) { $('words').textContent = e.message; yes.disabled = false; } };
ask('ask').then(show).catch(e => { $('title').textContent = 'This link isn’t working'; $('words').textContent = e.message; });
