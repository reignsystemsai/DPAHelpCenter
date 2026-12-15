import { days, dayColumn } from './credit-journey-model.mjs';
import { prepEntry, worstFirst } from './prephub-redesign-model.mjs';

const sections = [
  { key: 'new', title: 'New / Not Engaged' },
  { key: 'preparation', title: 'Engaged / Preparation' },
  { key: 'dpa', title: 'DPA Ready - Handoff' }
];
const headings = ['Name', 'Owner', 'Track', 'Source', 'State', 'Readiness', 'Status', 'Also needs', 'Last touch'];
const shortDay = label => ({ 'Day 0 +3h': '+3 hrs', 'Later/Monthly': 'Monthly', '100%': 'To 100%' })[label] || label;
const status = entry => entry.section === 'dpa' ? entry.handoff : entry.stalledDays ? `Stalled ${entry.stalledDays}d` :
  entry.moving ? 'Moving' : 'No step recorded';
const state = entry => entry.lead.nurtureState || '—';
const shortName = ({ lead }) => [lead.firstName, lead.lastName && lead.lastName[0] + '.'].filter(Boolean).join(' ') || lead.name;

export function mountPrepRedesign(root, options) {
  const { crm, escape: esc, date, openRecord, openDpa, assignOwner, persist, toast } = options;
  const filters = new Map();
  const work = new Set();
  let records = new Map();
  let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let previous = '';
  let pending = false;
  let scrollTimer;

  root.innerHTML = `<div class="ph-counters" aria-label="PrepHub totals"></div>
    <section class="ph-priority"><header><h2>Needs Doug Now</h2><button type="button" data-pause></button></header>
      <div class="ph-running" tabindex="0" aria-label="Priority leads"></div></section>
    <div class="ph-sections"></div>
    <dialog class="ph-dialog" aria-labelledby="ph-dialog-title"></dialog>`;

  const counters = root.querySelector('.ph-counters');
  const running = root.querySelector('.ph-running');
  const panel = root.querySelector('.ph-sections');
  const dialog = root.querySelector('.ph-dialog');
  const pause = root.querySelector('[data-pause]');
  const setPaused = value => {
    paused = value;
    pause.textContent = paused ? 'Resume' : 'Pause';
    pause.setAttribute('aria-pressed', String(paused));
  };
  setPaused(paused);
  pause.addEventListener('click', () => setPaused(!paused));
  scrollTimer = setInterval(() => {
    if (!root.isConnected) return clearInterval(scrollTimer);
    if (paused || dialog.open || !running.clientHeight || running.matches(':hover, :focus-within')) return;
    const limit = running.scrollHeight - running.clientHeight;
    if (limit > 0) running.scrollTop = running.scrollTop >= limit ? 0 : running.scrollTop + 1;
  }, 42);

  const leadButton = (entry, tag = false) => `<button type="button" data-ph-open="${esc(entry.lead.id)}"
    class="${tag ? 'ph-tag' : 'ph-name'} ${tag && entry.stalledDays ? 'ph-stalled' : ''}" title="${esc(entry.lead.name)}">${esc(tag ? shortName(entry) : entry.lead.name)}${tag && entry.stalledDays ? ` · ${entry.stalledDays}d` : ''}</button>`;
  const badge = entry => `<span class="ph-status ${entry.stalledDays ? 'ph-stalled' : ''}">${esc(status(entry))}</span>`;
  const lastTouch = entry => entry.lastTouch ? date(entry.lastTouch) : 'No touch yet';

  function table(list) {
    const rows = list.map(entry => `<tr data-ph-row="${esc(entry.lead.id)}">
      <th scope="row">${leadButton(entry)}</th><td>${entry.buyer ? `<button type="button" class="ph-owner" data-ph-owner="${entry.buyer.id}">${esc(entry.buyer.owner === 'Unassigned' ? 'Assign' : entry.buyer.owner || 'Assign')}</button>` : '—'}</td>
      <td>${esc(entry.track?.label || '—')}</td><td>${esc(entry.lead.leadSource || '—')}</td><td>${esc(state(entry))}</td>
      <td><span class="ph-readiness" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, entry.score))}%"></i></span> ${entry.score}%</td><td>${badge(entry)}</td>
      <td>${esc(entry.alsoNeeds.map(track => track.label).join(' · ') || '—')}</td><td>${esc(lastTouch(entry))}</td></tr>`).join('');
    return `<div class="ph-table-scroll"><table><thead><tr>${headings.map(title => `<th scope="col">${title}</th>`).join('')}</tr></thead>
      <tbody>${rows || '<tr><td colspan="9">No leads in this view.</td></tr>'}</tbody></table></div>`;
  }

  function workflow(list, templates, changed) {
    const messageDays = new Set(templates.filter(message => message.channel !== 'note').map(message => dayColumn(message.day_label)));
    const tracks = crm.tracks.map(track => ({ ...track, entries: list.filter(entry => entry.track?.key === track.key) }));
    const gauges = tracks.map(({ label, entries }) => {
      const moving = entries.filter(entry => entry.moving).length;
      const stalled = entries.filter(entry => entry.stalledDays).length;
      const tracked = moving + stalled;
      const percent = tracked ? Math.round(moving * 100 / tracked) : null;
      return `<article class="ph-gauge"><div class="ph-ring" style="--ph-progress:${percent ?? 0}%"><span>${percent === null ? '—' : percent + '%'}</span></div>
        <div><h4>${label}</h4><strong>${entries.length}</strong> ${entries.length === 1 ? 'lead' : 'leads'}<small>${moving} moving · ${stalled} stalled</small></div></article>`;
    }).join('');
    const lanes = tracks.map(track => `<tr><th scope="row">${track.label}</th>${track.key !== 'credit'
      ? `<td colspan="${days.length}" class="ph-empty">No Marketing journey published.</td>`
      : days.map(day => {
        const entries = track.entries.filter(entry => entry.dayLabel === day).sort(worstFirst);
        const collapse = entries.length >= 3;
        return `<td>${(collapse ? entries.slice(0, 1) : entries).map(entry => leadButton(entry, true)).join('')}
          ${collapse ? `<details class="ph-more"><summary aria-label="${entries.length - 1} more leads on ${day}">+${entries.length - 1}</summary><div>${entries.slice(1).map(entry => leadButton(entry, true)).join('')}</div></details>` : ''}</td>`;
      }).join('')}</tr>`).join('');
    return `<div class="ph-gauges">${gauges}</div>
      ${changed ? '<p class="ph-unavailable" role="status">Live journey progress is unavailable.</p>' : ''}
      <div class="ph-table-scroll ph-timeline"><table><thead><tr><th scope="col">Track</th>${days.map(day =>
        `<th scope="col">${shortDay(day)}${messageDays.has(day) ? '<span class="ph-dot" title="Marketing message" aria-label="Marketing message"></span>' : ''}</th>`).join('')}</tr></thead>
      <tbody>${lanes}</tbody></table></div>`;
  }

  function render({ customers, buyers, templates, journey, contact, sources, unavailable, now = Date.now() }, force = false) {
    const buyerMap = new Map(buyers.map(buyer => [buyer.dbId, buyer]));
    const templateMap = new Map(templates.map(template => [template.id, template]));
    const entries = customers.filter(lead => !lead.archived && !lead.purging).map(lead =>
      prepEntry(lead, buyerMap.get(lead.dbId), crm, templateMap, journey.get(lead.dbId), contact(lead), now));
    records = new Map(entries.map(entry => [entry.lead.id, entry]));
    const snapshot = JSON.stringify([sources, unavailable, entries.map(({ lead, buyer, ...entry }) =>
      [lead.id, lead.name, lead.leadSource, lead.nurtureState, lead.crmPriorityDone, buyer?.owner, entry]),
      templates.map(({ id, revision }) => [id, revision])]);
    if (!force && snapshot === previous) return;
    previous = snapshot;
    const inSection = key => entries.filter(entry => entry.section === key);
    counters.innerHTML = sections.map(({ key, title }) =>
      `<article class="stat"><span class="stat-label">${key === 'dpa' ? 'DPA Ready' : title}</span><strong class="stat-value">${inSection(key).length}</strong></article>`).join('') +
      `<article class="stat"><span class="stat-label">Google + Instagram leads</span><strong class="stat-value">${esc(sources.total)}</strong>
      <small>Google ${esc(sources.google)} · Instagram ${esc(sources.instagram)}</small></article>`;

    const scroll = running.scrollTop;
    const priority = entries.filter(entry => entry.section !== 'dpa' && (entry.stalledDays || !entry.lastTouch) &&
      entry.priorityKey !== entry.lead.crmPriorityDone).sort(worstFirst);
    running.innerHTML = priority.map((entry, index) => `<article class="ph-priority-row">
      <span class="ph-rank">${index + 1}</span><div>${leadButton(entry)}<small>${esc([
        entry.stalledDays ? status(entry) : 'No touch yet', entry.track?.label, entry.dayLabel,
        sections.find(section => section.key === entry.section).title
      ].filter(Boolean).join(' - '))}</small></div>
      <span class="ph-message">${esc(entry.nextMessage || 'No message scheduled')}</span>
      <div class="ph-actions"><button type="button" data-ph-open="${esc(entry.lead.id)}">Open</button>
      <button type="button" data-ph-move="${esc(entry.lead.id)}">Move</button><button type="button" data-ph-done="${esc(entry.lead.id)}">Done</button></div>
      </article>`).join('') || '<p class="ph-empty">No leads need attention.</p>';
    running.scrollTop = scroll;

    panel.innerHTML = sections.map(({ key, title }) => {
      const list = inSection(key);
      if (key === 'dpa') return `<section class="panel ph-section" data-ph-section="dpa"><header><h2>${title}</h2></header>
        <div class="ph-handoff">${['Hit 100%', 'Handoff in progress', 'Handoff done'].map(step => {
          const leads = list.filter(entry => entry.handoff === step);
          return `<section><h3>${step} <span>${leads.length}</span></h3>${leads.map(entry =>
            `<div class="ph-handoff-lead">${leadButton(entry)}${step === 'Handoff done' && entry.buyer ? `<button type="button" data-ph-dpa="${entry.buyer.id}">DPA Department</button>` : ''}</div>`
          ).join('') || '<p class="ph-empty">No leads.</p>'}</section>`;
        }).join('')}</div></section>`;
      const active = filters.get(key) || 'all';
      const workflowOpen = work.has(key);
      const filtered = active === 'all' ? list : list.filter(entry => entry.track?.key === active);
      return `<section class="panel ph-section" data-ph-section="${key}"><header>
        <h2>${title} <span>${list.length}</span></h2><div class="ph-tabs" role="group" aria-label="${title} view">
          <button type="button" data-ph-view="lead" aria-pressed="${!workflowOpen}">Lead view</button>
          <button type="button" data-ph-view="workflow" aria-pressed="${workflowOpen}">Nurture Workflow</button></div></header>
        ${workflowOpen ? workflow(list, templates, unavailable) : `<div class="ph-filters" role="group" aria-label="Filter by track">
          ${[{ key: 'all', label: 'All' }, ...crm.tracks].map(track => `<button type="button" data-ph-filter="${track.key}" aria-pressed="${active === track.key}">${track.label} <span>
            ${track.key === 'all' ? list.length : list.filter(entry => entry.track?.key === track.key).length}</span></button>`).join('')}</div>${table(filtered)}`}</section>`;
    }).join('');
  }

  function showDialog(entry, move = false) {
    const { lead, section, track, alsoNeeds } = entry;
    const phone = String(lead.phone || '').replace(/[^+\d]/g, '');
    const location = sections.find(item => item.key === section).title;
    const detail = (label, value) => `<div><dt>${label}</dt><dd>${esc(value || '—')}</dd></div>`;
    dialog.innerHTML = `<header><h2 id="ph-dialog-title">${esc(lead.name)}</h2><button type="button" data-ph-close aria-label="Close">Close</button></header>
      ${move ? `<form><label>Move to <select name="move" required><option value="">Choose a destination</option>
        <optgroup label="Track">${alsoNeeds.map(item => `<option value="track:${item.key}">${item.label}</option>`).join('')}</optgroup>
        <optgroup label="Section">${sections.filter(item => item.key !== section && item.key !== 'dpa').map(item =>
          `<option value="group:${item.key}">${item.title}</option>`).join('')}</optgroup></select></label>
        <button type="submit">Save move</button></form>` : `<dl>
        ${detail('Where', [location, track?.label, entry.dayLabel].filter(Boolean).join(' · '))}
        <div><dt>Status</dt><dd>${badge(entry)}</dd></div>${detail('Readiness', entry.score + '%')}${detail('State', state(entry))}
        ${detail('Scenario', entry.scenario)}${detail('Last touch', lastTouch(entry))}
        ${detail('Next message', [entry.nextMessage || 'No message scheduled', entry.nextDue && date(entry.nextDue)].filter(Boolean).join(' · '))}</dl>
        <footer>${/^[+]?[0-9]{7,15}$/.test(phone) ? `<a href="tel:${phone}">Call</a><a href="sms:${phone}">Text</a>`
          : '<button type="button" disabled>Call</button><button type="button" disabled>Text</button>'}
        <button type="button" data-ph-record="${esc(lead.id)}">Open in PrepHub</button></footer>`}`;
    if (move) dialog.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault();
      const [type, value] = new FormData(event.currentTarget).get('move').split(':');
      await save(entry, type, value, event.submitter, true);
    });
    dialog.showModal();
  }

  async function save(entry, type, value, button, close) {
    if (pending) return;
    pending = button.disabled = true;
    try {
      await persist(entry, type, value);
      if (close) dialog.close();
    } catch (error) {
      toast(error.message || 'Could not save the change.');
    } finally {
      pending = button.disabled = false;
    }
  }

  let input;
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) {
      const row = event.target.closest('[data-ph-row]');
      if (row) showDialog(records.get(row.dataset.phRow));
      return;
    }
    const { phOpen, phView, phFilter, phMove, phDone, phRecord, phOwner, phDpa } = button.dataset;
    const key = button.closest('[data-ph-section]')?.dataset.phSection;
    if (phView) {
      if (phView === 'workflow') work.add(key);
      else work.delete(key);
    }
    if (phFilter) filters.set(key, phFilter);
    if (phView || phFilter) {
      render(input, true);
      panel.querySelector(`[data-ph-section="${key}"] [data-ph-${phView ? 'view' : 'filter'}="${phView || phFilter}"]`)?.focus();
    }
    if (phOpen || phMove) showDialog(records.get(phOpen || phMove), Boolean(phMove));
    if (phDone) void save(records.get(phDone), 'done', null, button, false);
    if (button.hasAttribute('data-ph-close')) dialog.close();
    if (phRecord) { dialog.close(); openRecord(phRecord); }
    if (phOwner) assignOwner(phOwner);
    if (phDpa) openDpa(phDpa);
  });
  return data => { input = data; render(data); };
}
