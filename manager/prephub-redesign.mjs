import { days, dayColumn } from './credit-journey-model.mjs';
import { prepEntry, worstFirst } from './prephub-redesign-model.mjs';

const sections = [
  { key:'new', title:'New / Not Engaged', color:'var(--red)', note:'Came in, never logged in. Each lead drops straight into its nurture track.' },
  { key:'preparation', title:'Engaged / Preparation', color:'var(--blue)', note:'Logged in. Still on the same track, now getting the engaged messages.' },
  { key:'dpa', title:'DPA Ready · Handoff', color:'var(--green)', note:'Hit 100%. Here only to confirm the handoff to the DPA Department.' }
];
const headings = ['Name','Owner','Track','Source','State','Readiness','Status','Also needs','Last touch'];
const shortDay = value => ({ 'Day 0 +3h':'+3 hrs', 'Later/Monthly':'Monthly', '100%':'→ 100%' })[value] || value;
const laneX = index => ((index + .5) / days.length * 100).toFixed(2);
const status = entry => entry.section === 'dpa' ? entry.handoff :
  entry.stalledDays ? `Stalled ${entry.stalledDays}d` : entry.moving ? 'Moving' : 'No step recorded';
const nextText = entry => entry.nextMessage || (entry.track?.key !== 'credit' ? 'No Marketing journey' :
  entry.nextNote ? 'No upcoming Marketing step' : 'No message scheduled');

export function mountPrepRedesign(root, options) {
  const { crm, escape:esc, date, openRecord, openDpa, assignOwner, persist, toast,
    selected = new Set(), selectionChanged = () => {} } = options;
  const filters = new Map();
  const workflow = new Set();
  const dayKey = (section, track, day) => [section, track, day].join('|');
  let records = new Map(), buckets = new Map(), input, prior, busy = false, dragged;
  let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.innerHTML = `<div class="stats" aria-label="PrepHub totals"></div>
    <section class="ph-priority preserving-scroll"><div class="pqh"><div><b>Priority</b><em data-count>0</em>
      <span>Who needs you right now · worst first</span></div><button type="button" data-pause></button></div>
      <div class="pqw" tabindex="0" aria-label="Priority leads"><div data-list></div></div></section>
    <div data-sections></div><dialog class="ph-dialog" aria-labelledby="ph-dialog-title"></dialog>`;

  const find = selector => root.querySelector(selector);
  const counters = find('.stats'), running = find('.pqw'), listNode = find('[data-list]');
  const panels = find('[data-sections]'), dialog = find('dialog'), pause = find('[data-pause]');
  const renderPause = () => {
    pause.textContent = paused ? '▶ Resume' : '❚❚ Pause';
    pause.setAttribute('aria-pressed', String(paused));
  };
  renderPause();
  pause.onclick = () => { paused = !paused; renderPause(); };
  const timer = setInterval(() => {
    if (!root.isConnected) { clearInterval(timer); return; }
    if (paused || dialog.open || !running.clientHeight || running.matches(':hover, :focus-within')) return;
    const max = running.scrollHeight - running.clientHeight;
    if (max > 0) running.scrollTop = running.scrollTop >= max ? 0 : running.scrollTop + 1;
  }, 42);

  const name = (entry, cls = 'op', label = entry.lead.name, style = '') =>
    `<button type="button" class="${cls}" ${style} data-open="${esc(entry.lead.id)}">${esc(label)}</button>`;
  const touch = entry => entry.lastTouch ? date(entry.lastTouch) : '—';
  const badge = entry => `<span class="${entry.stalledDays ? 'stl' : entry.moving ? 'mvg' : 'lt'}">${esc(status(entry))}</span>`;
  const card = (number, title, percent, color) => `<div class="st"><b>${esc(number)}</b><span>${title}</span><i style="--w:${percent}%;--c:${color}"></i></div>`;

  function table(entries, key) {
    const selectAll = entries.length && entries.every(entry => selected.has(entry.lead.id));
    return `<div class="tk"><table><thead><tr><th scope="col" style="width:28px"><input type="checkbox" data-all="${key}" aria-label="Select visible leads" ${selectAll?'checked':''}></th>
      ${headings.map(title => `<th scope="col">${title}</th>`).join('')}</tr></thead><tbody>${entries.map(entry => {
      const { lead, buyer, track, score } = entry;
      const owner = buyer?.owner && buyer.owner !== 'Unassigned' ? buyer.owner : 'Assign';
      const seg = [1,2,3,4].map(i => `<u class="${score >= i*25?'f':''}"></u>`).join('');
      return `<tr data-ph-row="${esc(lead.id)}"><td><input type="checkbox" data-select="${esc(lead.id)}" aria-label="Select ${esc(lead.name)}" ${selected.has(lead.id)?'checked':''}></td>
        <td><div class="nm"><i style="background:var(--gc)"></i><s draggable="true" data-drag="${esc(lead.id)}" aria-hidden="true">⠿</s>${name(entry)}</div></td>
        <td>${buyer ? `<button class="as" type="button" data-owner="${buyer.id}">${esc(owner)}</button>` : '—'}</td>
        <td>${track ? `<span class="tp">${esc(track.label)}</span>` : '—'}</td><td>${esc(lead.leadSource || '—')}</td><td>${esc(lead.nurtureState || '—')}</td>
        <td><div class="rd"><div class="seg" style="--c:var(--gc)" aria-hidden="true">${seg}</div>${score}%</div></td>
        <td>${badge(entry)}</td><td>${esc(entry.alsoNeeds.map(item => item.label).join(', ') || '—')}</td><td class="lt">${esc(touch(entry))}</td></tr>`;
    }).join('') || '<tr><td colspan="10" class="lt">No leads in this view.</td></tr>'}</tbody></table></div>`;
  }

  function renderWorkflow(entries, key, messages, unavailable) {
    const tracks = crm.tracks.map(track => ({...track, list:entries.filter(entry => entry.track?.key === track.key)}));
    const circumference = 2 * Math.PI * 30;
    const cards = tracks.map(({ label, list }) => {
      const moving = list.filter(entry => entry.moving).length;
      const stalled = list.filter(entry => entry.stalledDays).length;
      const tracked = moving + stalled;
      const ratio = tracked ? moving / tracked : 0;
      return `<div class="hgc"><svg viewBox="0 0 76 76" width="76" height="76" aria-hidden="true">
        <circle cx="38" cy="38" r="30" fill="none" stroke="#E9EDF5" stroke-width="3"/>
        <circle cx="38" cy="38" r="30" fill="none" stroke="var(--gc)" stroke-width="3" stroke-linecap="round"
          stroke-dasharray="${circumference*ratio} ${circumference}" transform="rotate(-90 38 38)" class="rg" style="filter:drop-shadow(0 0 6px var(--gc))"/>
        <text x="38" y="43" text-anchor="middle" font-size="18" font-weight="300" fill="#0A1328">${list.length}</text></svg>
        <div><b>${label}</b><span><i style="color:var(--gc)">${moving}</i> moving · <i style="color:var(--navy)">${stalled}</i> stalled</span>
        <small>${tracked ? Math.round(ratio*100)+'% in motion' : 'No journey activity'}</small></div></div>`;
    }).join('');
    const rails = tracks.map(track => {
      const isCredit = track.key === 'credit';
      const subtitle = isCredit ? 'Credit Journey (Marketing tab)' :
        track.key === 'taxes' ? 'No published Marketing timeline' : 'Journey not built yet';
      return `<div class="ln"><div class="lb"><b>${track.label}</b><span>${subtitle}</span></div><div class="rail">
        <i class="line"></i><i class="scan" style="--c:var(--gc)"></i>${days.map((day, i) => {
        const left = laneX(i);
        const notes = isCredit ? messages.get(day) : null;
        const marker = `<i class="node${notes?.length ? ' on' : ''}" style="left:${left}%" title="${esc(notes?.join(' · ') || '')}"></i>`;
        if (!isCredit) return marker;
        const atDay = track.list.filter(entry => entry.dayLabel === day).sort(worstFirst);
        if (!atDay.length) return marker;
        const pod = (entry, lower = '') => {
          const { firstName, lastName } = entry.lead;
          const abbreviated = firstName ? firstName + (lastName ? ' '+lastName[0]+'.' : '') : entry.lead.name;
          return `<button type="button" class="pod${entry.stalledDays ? ' st' : ''}${lower}" style="left:${left}%;--c:${entry.stalledDays?'var(--navy)':'var(--gc)'}" data-open="${esc(entry.lead.id)}" title="${esc(entry.lead.name)}">${esc(abbreviated)}${entry.stalledDays ? ` <em>${entry.stalledDays}d</em>` : ''}</button>`;
        };
        if (atDay.length <= 2) return marker + pod(atDay[0]) + (atDay[1] ? pod(atDay[1], ' lo') : '');
        const bucket = dayKey(key, track.key, day);
        buckets.set(bucket, { entries:atDay, track:track.label, day });
        return marker + pod(atDay[0]) + `<button type="button" class="pod lo more" data-more="${esc(bucket)}"
          style="left:${left}%;--c:var(--gc)" aria-label="${atDay.length-1} more leads on ${shortDay(day)}">+${atDay.length-1}</button>`;
      }).join('')}</div></div>`;
    }).join('');
    return `<div class="hud"><div class="hg">${cards}</div>${unavailable ? '<p class="lt" role="status">Delivery history is temporarily unavailable.</p>' : ''}
      <div class="lane-scroll"><div class="lanes"><div class="hd"><div></div><div class="days">${days.map((day,i) =>
        `<span style="left:${laneX(i)}%">${shortDay(day).toUpperCase()}</span>`).join('')}</div></div>${rails}</div></div>
      <div class="hft"><span><i style="background:var(--gc)"></i>Moving</span><span><i style="background:var(--navy)"></i>Stalled</span>
      <span><i class="ho2"></i>Message goes out here</span><span>Click any lead for details</span></div></div>`;
  }

  function render(force = false) {
    const { customers, buyers, templates, journey, contact, sources, unavailable, now = Date.now() } = input;
    const buyerMap = new Map(buyers.map(buyer => [buyer.dbId, buyer]));
    const templateMap = new Map(templates.map(template => [template.id, template]));
    const entries = customers.filter(lead => !lead.archived && !lead.purging).map(lead =>
      prepEntry(lead, buyerMap.get(lead.dbId), crm, templateMap, journey.get(lead.dbId), contact(lead), now));
    records = new Map(entries.map(entry => [entry.lead.id, entry]));
    const snapshot = JSON.stringify([sources, unavailable, [...selected], entries.map(({lead,buyer,...entry}) =>
      [lead.id,lead.name,lead.leadSource,lead.nurtureState,lead.crmPriorityDone,buyer?.owner,entry]),templates.map(t=>[t.id,t.revision])]);
    if (!force && snapshot === prior) return;
    prior = snapshot;
    buckets = new Map();
    const inSection = key => entries.filter(entry => entry.section === key);
    counters.innerHTML = sections.map(({key,title,color}) => {
      const count = inSection(key).length;
      return card(count, key === 'dpa' ? 'DPA Ready' : title, entries.length ? Math.round(count/entries.length*100) : 0, color);
    }).join('') + card(`${sources.google} · ${sources.instagram}`, 'Google · Instagram leads', 100, 'var(--navy)');

    const scroll = running.scrollTop;
    const priority = entries.filter(entry => entry.section !== 'dpa' && (entry.stalledDays || !entry.lastTouch)
      && entry.priorityKey !== entry.lead.crmPriorityDone).sort(worstFirst);
    find('[data-count]').textContent = priority.length;
    listNode.innerHTML = priority.map((entry,index) => {
      const section = sections.find(item=>item.key === entry.section);
      const why = [entry.stalledDays ? status(entry) : 'No touch yet', entry.track?.label, shortDay(entry.dayLabel)?.toUpperCase(),
        entry.section === 'new' ? 'Not engaged' : 'Engaged'].filter(Boolean).join(' · ');
      const next = [nextText(entry),entry.nextMessage && entry.nextNote].filter(Boolean).join(' · ');
      return `<div class="pr"><b class="rk">${index+1}</b><i style="background:${section.color}"></i>
        ${name(entry,'op nm2',entry.lead.name,`title="${esc(entry.lead.name)}"`)}<span class="why" title="${esc(why)}">${esc(why)}</span>
        <span class="nx2" title="${esc(next)}">Next: ${esc(next)}</span><span class="act">${name(entry,'','Open')}
        <select data-move="${esc(entry.lead.id)}" aria-label="Move ${esc(entry.lead.name)}"><option value="">Move…</option>
        ${crm.tracks.filter(track=>track.key!==entry.track?.key && crm.progress(entry.lead).sections[track.key]!==25).map(track=>`<option value="track:${track.key}">${track.label} track</option>`).join('')}
        ${sections.filter(item=>item.key!=='dpa' && item.key!==section.key).map(item=>`<option value="group:${item.key}">${item.title}</option>`).join('')}</select>
        <button class="dn" type="button" data-done="${esc(entry.lead.id)}">Done</button></span></div>`;
    }).join('') || '<p class="lt pad">No leads need attention.</p>';
    running.scrollTop = scroll;

    const messages = new Map();
    for (const template of templates) {
      const column = dayColumn(template.day_label);
      if (!column || template.channel === 'note') continue;
      if (!messages.has(column)) messages.set(column, []);
      messages.get(column).push(template.label || template.subject);
    }
    panels.innerHTML = sections.map(({key,title,color,note}) => {
      const list = inSection(key);
      if (key === 'dpa') return `<section class="pn" data-ph-section="dpa" style="--gc:${color}"><div class="tabs">
        <div class="tb on">⌄ ${title} <em>${list.length}</em></div><small>${note}</small></div>
        <div class="ho">${['Hit 100%','Handoff in progress','Handoff done'].map(step => `<div><b>${step}${step==='Handoff done'?' · in DPA Department':''}</b>
          ${list.filter(entry=>entry.handoff===step).map(entry=>name(entry,'chip2')).join('') || '<span class="lt">—</span>'}</div>`).join('')}</div></section>`;
      const open = workflow.has(key);
      const active = filters.get(key) || 'all';
      return `<section class="pn" data-ph-section="${key}" style="--gc:${color}"><div class="tabs" role="group" aria-label="${title} view">
        <button type="button" class="tb${open?'':' on'}" data-view-mode="leads" aria-pressed="${!open}">⌄ ${title} <em>${list.length}</em></button>
        <button type="button" class="tb${open?' on':''}" data-view-mode="wf" data-v="wf" aria-pressed="${open}">› Nurture Workflow</button><small>${note}</small></div>
        ${open ? renderWorkflow(list,key,messages,unavailable) : `<div class="sg" role="group" aria-label="Filter by track">
          ${[{key:'all',label:'All'},...crm.tracks].map(track=>`<button type="button" data-track="${track.key}" aria-pressed="${track.key===active}"
            class="${track.key===active?'on':''}">${track.label} <em>${track.key==='all'?list.length:list.filter(entry=>entry.track?.key===track.key).length}</em></button>`).join('')}</div>
          ${table(active==='all'?list:list.filter(entry=>entry.track?.key===active),key)}`}</section>`;
    }).join('');
    syncChecks();
  }

  const show = (color, body) => {
    dialog.innerHTML = `<div class="tc" style="--c:${color}"><button type="button" class="x" data-close aria-label="Close">✕</button>${body}</div>`;
    if (!dialog.open) dialog.showModal();
  };

  function showLead(entry) {
    if (!entry) return;
    const section = sections.find(item=>item.key===entry.section);
    const {lead,track} = entry;
    const phone = String(lead.phone || '').replace(/[^+\d]/g,'');
    const field = ([label,value]) => `<div><span>${label}</span><b>${esc(value||'—')}</b></div>`;
    const fact = (label,value) => `<p><span>${label}</span>${esc(value||'—')}</p>`;
    const next = [nextText(entry),entry.nextMessage && entry.nextNote,entry.nextDue && date(entry.nextDue)].filter(Boolean).join(' · ');
    show(section.color,`<small>${section.title}${track ? ' · '+esc(track.label)+' track' : ''}</small><h3 id="ph-dialog-title">${esc(lead.name)}</h3>
      <div class="tg">${[['Where',shortDay(entry.dayLabel)],['Status',status(entry)],['Readiness',entry.score+'%'],['State',lead.nurtureState]].map(field).join('')}</div>
      ${fact('Scenario',entry.scenario)}${fact('Last touch',touch(entry))}${fact('Next message',next)}
      <div class="tb2">${/^\+?\d{7,15}$/.test(phone) ? `<a href="tel:${phone}">Call</a><a href="sms:${phone}">Text</a>` :
        '<button type="button" disabled>Call</button><button type="button" disabled>Text</button>'}
      <button type="button" data-record="${esc(lead.id)}">Open in PrepHub</button>
      ${entry.handoff==='Handoff done' && entry.buyer ? `<button type="button" data-dpa="${entry.buyer.id}">DPA Department</button>` : ''}</div>`);
  }

  async function save(entry,type,value,control) {
    if (!entry || busy) return;
    busy = true;
    if (control) control.disabled = true;
    try { await persist(entry,type,value); }
    catch (error) { toast(error.message || 'Could not save the change.'); }
    finally { if (control) { control.disabled=false; if (control.matches('select')) control.value=''; } busy=false; }
  }

  function syncChecks() {
    for (const section of panels.querySelectorAll('[data-all]')) {
      const checks = [...section.closest('table').querySelectorAll('[data-select]')];
      const count = checks.filter(check=>check.checked).length;
      section.checked = Boolean(checks.length && count===checks.length);
      section.indeterminate = count>0 && count<checks.length;
    }
  }

  root.addEventListener('change', event => {
    const control = event.target;
    const { move, select, all } = control.dataset;
    if (move && control.value) {
      const [type,value] = control.value.split(':');
      void save(records.get(move),type,value,control);
    }
    if (select || all) {
      const checks = select ? [control] : control.closest('table').querySelectorAll('[data-select]');
      for (const check of checks) {
        check.checked = control.checked;
        if (control.checked) selected.add(check.dataset.select); else selected.delete(check.dataset.select);
      }
      syncChecks();
      selectionChanged();
    }
  });
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) {
      const row = event.target.closest('[data-ph-row]');
      if (row && !event.target.closest('input,[data-drag]')) showLead(records.get(row.dataset.phRow));
      if (event.target===dialog) dialog.close();
      return;
    }
    const { open, viewMode, track, record, owner, dpa, more, done } = button.dataset;
    const key = button.closest('[data-ph-section]')?.dataset.phSection;
    if (viewMode === 'wf') workflow.add(key);
    if (viewMode === 'leads') workflow.delete(key);
    if (track) filters.set(key,track);
    if (viewMode || track) {
      render(true);
      find(`[data-ph-section="${key}"] [data-${viewMode?'view-mode':'track'}="${viewMode||track}"]`)?.focus();
    }
    if (open) showLead(records.get(open));
    if (done) void save(records.get(done),'done',null,button);
    if (more) {
      const bucket = buckets.get(more);
      if (bucket) show('var(--navy)',`<small>${bucket.track} track · ${shortDay(bucket.day)}</small>
        <h3 id="ph-dialog-title">${bucket.entries.length} leads here</h3>${bucket.entries.map(entry=>
          `<button type="button" class="row2" data-open="${esc(entry.lead.id)}"><b>${esc(entry.lead.name)}</b><span>${esc(status(entry))}</span></button>`).join('')}`);
    }
    if (button.hasAttribute('data-close')) dialog.close();
    if (record) { dialog.close(); openRecord(record); }
    if (owner) assignOwner(owner);
    if (dpa) { dialog.close(); openDpa(dpa); }
  });
  const dropPanel = event => event.target.closest('[data-ph-section]:not([data-ph-section="dpa"])');
  root.addEventListener('dragstart', event => {
    dragged = event.target.dataset.drag;
    if (dragged) event.dataTransfer.setData('text/plain',dragged);
  });
  root.addEventListener('dragover', event => {
    const panel = dropPanel(event);
    if (dragged && panel) { event.preventDefault(); panel.setAttribute('data-drag-over',''); }
  });
  root.addEventListener('dragleave', event => {
    const panel = dropPanel(event);
    if (panel && !panel.contains(event.relatedTarget)) panel.removeAttribute('data-drag-over');
  });
  root.addEventListener('drop', event => {
    const panel = dropPanel(event);
    const entry = records.get(dragged);
    if (!entry || !panel) return;
    event.preventDefault();
    panel.removeAttribute('data-drag-over');
    if (panel.dataset.phSection!==entry.section) void save(entry,'group',panel.dataset.phSection);
  });
  root.addEventListener('dragend', () => { dragged=undefined; find('[data-drag-over]')?.removeAttribute('data-drag-over'); });
  return data => { input=data; render(); };
}
