// Realtor tools, opened over RealtorLeve or the Manager. Standalone: it adds one button and one window, and changes nothing else on the page.
// It hands the sign-in you already have to the tools and to nobody else.
(() => {
  'use strict'; if (window.realtorTools) return;
  const TOOLS = window.REALTOR_TOOLS_AT || 'https://fthomebuyers.com', demo = !!window.REALTOR_TOOLS_SAMPLE, leve = /leadleve/.test(location.hostname) || !!window.REALTOR_TOOLS_LEVE;
  const css = document.createElement('style'); css.textContent = `.rt-w{position:fixed;inset:0;z-index:99999;background:rgba(2,17,36,.5);display:grid;place-items:center;padding:24px}.rt-b{position:relative;width:min(760px,100%);height:min(920px,100%);background:#fff;border-radius:22px;overflow:hidden;box-shadow:0 30px 80px rgba(2,17,36,.35)}.rt-b iframe{border:0;width:100%;height:100%;display:block}.rt-x{position:absolute;top:14px;right:16px;width:44px;height:44px;border:0;border-radius:50%;background:#fff;color:#021124;font:600 26px/1 Inter,Arial,sans-serif;cursor:pointer;box-shadow:0 5px 14px rgba(2,17,36,.2)}
.rt-go{min-height:48px;padding:0 24px;border:0;border-radius:14px;background:#D22630;color:#fff;font:700 16px Inter,Arial,sans-serif;cursor:pointer;box-shadow:0 8px 20px rgba(210,38,48,.22)}.rt-card{margin:0 0 18px}@media(max-width:640px){.rt-w{padding:0}.rt-b{height:100%;border-radius:0}}`; document.head.append(css);
  const key = async () => { if (leve) { try { return { session: localStorage.getItem('ph_ws_session') || '' }; } catch (e) { return { session: '' }; } } const c = typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient, r = await c?.auth.getSession(); return { manager: r?.data?.session?.access_token || '' }; };
  window.realtorTools = (lead) => {
    document.querySelector('.rt-w')?.remove(); const w = document.createElement('div'); w.className = 'rt-w'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Realtor tools'); w.innerHTML = '<div class="rt-b"><iframe title="Realtor tools" allow="microphone; clipboard-write"></iframe><button class="rt-x" type="button" aria-label="Close">\u00d7</button></div>';
    const f = w.querySelector('iframe'), was = document.documentElement.style.overflow, hear = async (e) => { if (e.source !== f.contentWindow || ![new URL(TOOLS).origin, 'https://fthomebuyers.com', 'https://www.fthomebuyers.com'].includes(e.origin) || e.data?.type !== 'realtor-tools-ready' || demo) return; f.contentWindow.postMessage({ type: 'realtor-tools', ...(await key()), lead: lead || undefined }, e.origin); };
    const shut = () => { removeEventListener('message', hear); removeEventListener('keydown', esc); document.documentElement.style.overflow = was; w.remove(); }, esc = (e) => { if (e.key === 'Escape') shut(); }; addEventListener('message', hear); addEventListener('keydown', esc); w.querySelector('.rt-x').onclick = shut; document.documentElement.style.overflow = 'hidden'; f.src = TOOLS + '/m/?desk' + (demo ? '=sample' : ''); document.body.append(w);
  };
  // Manager: a button in the buyer's record, and one at the top of the DPA Department. RealtorLeve: one card at the top of its first page.
  const btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'rt-go'; b.textContent = t; b.onclick = f; return b; };
  // Only the realtor these tools belong to sees the button.
  let mine = demo, tried = '', wait = 0;
  const check = async () => { if (Date.now() < wait) return; wait = Date.now() + 3000; const k = await key(), v = k.session || k.manager; if (!v || v === tried) return; tried = v; try { const r = await fetch('https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/ft-offer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'pro_clients', app: true, desk: true, ...k }) }); if (r.ok) { mine = true; place(); } else if (r.status >= 500) tried = ''; } catch (e) { tried = ''; } };
  const place = () => {
    if (!mine) { check(); return; }
    const only = () => { const c = document.createElement('div'); c.className = 'rt-card'; c.append(btn('Open realtor tools', () => window.realtorTools())); return c; };
    if (leve) { const name = document.querySelector('.shell')?.textContent || '', first = document.querySelector('.shell nav button.on') === document.querySelector('.shell nav button:not(.navtoggle):not(.navtoggle *)'), m = document.querySelector('.shell main'), old = document.querySelector('.rt-card'); if (!m || !first || !/realtor\s*leve/i.test(name)) return old?.remove(); if (!old) m.prepend(only()); return; }
    const rl = document.getElementById('view-realtorleve'); if (rl && !rl.querySelector('.rt-card')) rl.prepend(only());
    const add = document.getElementById('addQualifiedLead'); if (add && !add.parentNode.querySelector('.rt-go')) add.before(btn('Open realtor tools', () => window.realtorTools()));
    const s = document.getElementById('buyerWebinarActivity')?.closest('.drawer-section'), id = s?.querySelector('[data-nurture-lead]')?.dataset.nurtureLead; if (s && id && !s.parentNode.querySelector('.rt-go')) { const x = document.createElement('section'); x.className = 'drawer-section'; x.append(btn('Open realtor tools', () => window.realtorTools(id))); s.before(x); }
  };
  new MutationObserver(place).observe(document.body, { childList: true, subtree: true }); place(); if (!mine) { const again = setInterval(() => (mine ? clearInterval(again) : check()), 3500); }
})();
