import { arrivedLabel } from './prephub-sections-model.mjs?v=6';

const presets = new Map([
  ['today','Today'], ['week','This week'], ['30','Last 30 days'], ['12months','Last 12 months'], ['custom','Custom range']
]);
const et = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const iso = date => date.toISOString().slice(0,10);
const utc = date => new Date(date+'T00:00:00Z');
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(+utc(value)) && iso(utc(value))===value;
const oneDay = 86400000;

export function prepDateRange(key, custom, now = new Date()) {
  if (key === 'custom') return isDate(custom.from) && isDate(custom.through) && custom.from<=custom.through ? {...custom} : null;
  const through = et.format(now);
  const from = utc(through);
  if (key === 'week') from.setUTCDate(from.getUTCDate() - (from.getUTCDay()+6)%7);
  if (key === '30') from.setUTCDate(from.getUTCDate()-29);
  if (key === '12months') {
    const wanted = from.getUTCDate();
    from.setUTCDate(1);
    from.setUTCFullYear(from.getUTCFullYear()-1);
    const last = new Date(Date.UTC(from.getUTCFullYear(),from.getUTCMonth()+1,0)).getUTCDate();
    from.setUTCDate(Math.min(wanted,last)+1);
  }
  return {from:iso(from),through};
}

const icons = {
  calendar:'<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4m8-4v4"/>',
  chevron:'<path d="m6 9 6 6 6-6"/>',
  open:'<path d="M7 17 17 7M8 7h9v9"/>',
  move:'<path d="M7 4v16M3 8l4-4 4 4m6 12V4m4 12-4 4-4-4"/>',
  done:'<path d="m5 12.5 4.5 4.5L19 7.5"/>'
};
const icon = (key,size=16) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg>`;

export function mountTopPriorities(root,{ escape:esc, onRangeChange, sectionInfo, shortDay, nextText, phoneActions }) {
  root.innerHTML = `<div class="tp-field">
    <header class="tp-header">
      <div><h2 class="tp-wordmark">PREP<span>HUB</span></h2><span data-caption></span></div>
      <div class="ph-top-tools"><button class="tp-btn tp-range-button" type="button" data-agents>Agents</button><div class="tp-range">
        <button class="tp-btn tp-range-button" type="button" data-range-toggle aria-expanded="false" aria-controls="prep-counter-range">
          ${icon('calendar',15)}<span data-range-label></span>${icon('chevron',12)}</button>
        <div class="tp-dropdown" id="prep-counter-range" aria-label="PrepHub date range" hidden>
          ${[...presets].map(([key,label])=>`<button type="button" data-period="${key}">${label}<span aria-hidden="true">●</span></button>`).join('')}
          <div class="tp-dates" hidden>
            <label>From<input type="date" data-from></label><label>To<input type="date" data-through></label>
            <p data-range-error role="status"></p>
          </div>
        </div>
      </div></div>
    </header>
    <div class="tp-counters" aria-label="PrepHub counters" aria-live="polite"></div>
    <section class="tp-panel" aria-labelledby="prep-top-priorities-title">
      <header class="tp-panel-header">
        <div><div class="tp-kicker"><i class="tp-pulse" aria-hidden="true"></i>LIVE QUEUE · WORST FIRST</div>
        <div class="tp-title"><h2 id="prep-top-priorities-title">Top Priorities</h2><span data-count>0</span></div></div>
        <button class="tp-btn tp-toggle" type="button" data-pause></button>
      </header>
      <div class="tp-scroll" tabindex="0" aria-label="Top Priorities leads"><div data-list></div></div>
    </section>
  </div>`;
  const el = selector=>root.querySelector(selector);
  const rangeButton=el('[data-range-toggle]'), menu=el('.tp-dropdown'), dates=el('.tp-dates');
  const from=el('[data-from]'), through=el('[data-through]');
  const counters=el('.tp-counters'), queue=el('.tp-scroll'), list=el('[data-list]'), pause=el('[data-pause]');
  let key='today', menuOpen=false, clock;
  let paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let queueContent, counterContent;

  const updatePause=()=>{
    pause.textContent=paused ? '▶ Resume' : '❚❚ Pause';
    pause.setAttribute('aria-pressed',String(paused));
  };
  updatePause();
  pause.onclick=()=>{paused=!paused;updatePause();};
  const timer=setInterval(()=>{
    if (!root.isConnected) {clearInterval(timer);return;}
    if (paused || !queue.clientHeight || queue.matches(':hover,:focus-within') || root.closest('.view')?.querySelector('dialog[open]')) return;
    const last=queue.scrollHeight-queue.clientHeight;
    if(last>0) queue.scrollTop=queue.scrollTop>=last?0:queue.scrollTop+1;
  },42);

  function setMenu(open, restore=false) {
    menuOpen=open;
    menu.hidden=!open;
    rangeButton.setAttribute('aria-expanded',String(open));
    if (restore) rangeButton.focus();
  }
  rangeButton.onclick=()=>setMenu(!menuOpen);
  root.addEventListener('focusout',event=>{
    if (menuOpen && !event.target.closest('.tp-panel') && event.relatedTarget && !event.relatedTarget.closest('.tp-range')) setMenu(false);
  });
  root.ownerDocument.addEventListener('pointerdown',event=>{
    if (menuOpen && !event.target.closest('.tp-range')) setMenu(false);
  });
  root.addEventListener('keydown',event=>{
    if (menuOpen && event.key==='Escape') {event.stopPropagation();setMenu(false,true);}
  });

  function selectedRange(now) {
    clock = new Date(now);
    const range = prepDateRange(key, {from:from.value, through:through.value}, clock);
    const label = presets.get(key);
    el('[data-caption]').textContent = 'SHOWING · ' + label.toUpperCase();
    el('[data-range-label]').textContent = label;
    for (const choice of menu.querySelectorAll('[data-period]')) {
      choice.setAttribute('aria-pressed', String(choice.dataset.period === key));
    }
    dates.hidden = key !== 'custom';
    el('[data-range-error]').textContent = range ? '' : from.value && through.value
      ? 'Choose a To date on or after From.' : 'Choose both dates.';
    return range;
  }

  function renderCounters(summary) {
    const card = (value, title, width, color, extra='') => `<article class="tp-stat"${extra}><div>${esc(value)}</div><span>${title}</span>
      <i aria-hidden="true"><b style="--width:${width}%;--color:${color}"></b></i></article>`;
    const share = count => summary?.total ? 100 * count / summary.total : 0;
    const values = sectionInfo.map(({key,title,color}) => {
      const count = summary?.groups[key].length;
      return card(count ?? '—', key === 'dpa' ? 'DPA Ready' : title, share(count), color);
    });
    const creditCount = root.ownerDocument.getElementById('prepCreditPlanCount')?.textContent.trim() || '—';
    values.push(card(creditCount, 'Credit repair requests', 100, 'var(--red,#D22630)',
      ' data-credit-requests role="button" tabindex="0" title="View credit repair requests"'));
    const sources = summary?.sources;
    values.push(card(sources ? sources.google : '—', 'Google', share(sources?.google), 'var(--navy)'));
    values.push(card(sources ? sources.instagram : '—', 'Instagram', share(sources?.instagram), 'var(--navy)'));
    values.push(card(sources ? sources.other : '—', 'Other / unknown', share(sources?.other), 'var(--navy)'));
    values.push(card(summary?.total ?? '—', 'Total leads', 100, 'var(--navy)'));
    const html = values.join('');
    if (counterContent !== html) { counterContent = html; counters.innerHTML = html; }
    lastSummary = summary;
  }
  let lastSummary;
  counters.addEventListener('click', event => {
    if (event.target.closest('[data-credit-requests]')) root.ownerDocument.getElementById('openCreditPlanRequests')?.click();
  });
  counters.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-credit-requests]')) {
      event.preventDefault(); root.ownerDocument.getElementById('openCreditPlanRequests')?.click();
    }
  });
  const liveLine = () => {
    const doc = root.ownerDocument, site = doc.getElementById('websiteLiveCount')?.textContent.trim() || '—',
      prep = doc.getElementById('prephubLiveCount')?.textContent.trim() || '—';
    let chip = root.querySelector('[data-live-line]');
    if (!chip) { chip = doc.createElement('span'); chip.dataset.liveLine = ''; chip.className = 'tp-live-line'; el('[data-caption]').after(chip); }
    chip.innerHTML = `<i aria-hidden="true"></i>LIVE · ${esc(site)} ON SITE · ${esc(prep)} IN PREPHUB`;
  };
  const watcher = new MutationObserver(() => { renderCounters(lastSummary); liveLine(); });
  for (const id of ['prepCreditPlanCount','websiteLiveCount','prephubLiveCount']) {
    const node = root.ownerDocument.getElementById(id);
    if (node) watcher.observe(node, {subtree:true, childList:true, characterData:true});
  }
  liveLine();

  menu.addEventListener('click',event=>{
    const button=event.target.closest('[data-period]');
    if (!button) return;
    key=button.dataset.period;
    if (key==='custom') {
      const today=prepDateRange('today',{},clock);
      from.value ||= today.from;
      through.value ||= today.through;
    } else setMenu(false,true);
    onRangeChange();
    if (key==='custom') from.focus();
  });
  dates.addEventListener('change',onRangeChange);

  function renderQueue(priority) {
    const html=priority.map((entry,index)=>{
      const section=sectionInfo.find(item=>item.key===entry.section);
      const meta=[entry.track?.label,shortDay(entry.dayLabel),section.title].filter(Boolean).join(' · ');
      const next=[nextText(entry),entry.nextMessage && entry.nextNote].filter(Boolean).join(' · ');
      const button=(action,label)=>`<button type="button" class="tp-btn tp-action${action==='done'?' tp-done':''}"
        data-${action}="${esc(entry.lead.id)}" aria-label="${label} ${esc(entry.lead.name)}" title="${label}">${icon(action)}</button>`;
      return `<div class="tp-row">
        <span class="tp-rank">${String(index+1).padStart(2,'0')}</span>
        <div class="tp-person"><button class="tp-name" type="button" data-open="${esc(entry.lead.id)}">${esc(entry.lead.name)}</button>
          ${phoneActions(entry.lead.phone,esc)}<span class="tp-meta" title="${esc(meta)}"><i style="--color:${section.color}" aria-hidden="true"></i><span>${esc(meta)}</span></span><span class="tp-meta">Came in ${esc(arrivedLabel(entry.lead.intakeCreatedAt))}</span></div>
        <div class="tp-detail"><b>${entry.stalledDays?`${entry.stalledDays}d`:'—'}</b><small>${entry.stalledDays?'Stalled':'No touch yet'}</small></div>
        <div class="tp-detail tp-message"><small>Next</small><span title="${esc(next)}">${esc(next)}</span></div>
        <div class="tp-actions">${button('open','Open')}${button('move','Move')}${button('done','Done')}</div>
      </div>`;
    }).join('') || '<p class="tp-empty">No leads need attention.</p>';
    if (html===queueContent) return;
    queueContent=html;
    const scroll=queue.scrollTop;
    el('[data-count]').textContent=priority.length;
    list.innerHTML=html;
    queue.scrollTop=scroll;
  }

  return {
    selectedRange,
    paint(summary, priority) {
      renderCounters(summary);
      renderQueue(priority);
    }
  };
}
