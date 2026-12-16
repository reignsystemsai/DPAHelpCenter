import { days, dayColumn } from './credit-journey-model.mjs';
import { archiveMonths, archiveWhen, sectionEntry } from './prephub-sections-model.mjs';
import { sectionViews } from './prephub-sections.mjs';
import { prepEntry, worstFirst } from './prephub-redesign-model.mjs';
import { mountTopPriorities } from './prephub-top-priorities.mjs?v=2';
import { mountAgentDialogs, ownerButton, phoneActions } from './prephub-agent-ui.mjs';

const sections = [
  { key:'new', title:'New / Not Engaged', color:'var(--red)', note:'Awaiting first PrepHub login.' },
  { key:'preparation', title:'Engaged / Preparation', color:'var(--blue)', note:'Preparing in PrepHub.' },
  { key:'dpa', title:'DPA Ready - Handoff', color:'var(--green)', note:'Review handoffs to the DPA Department.' }
];

const shortDay = value => ({ 'Day 0 +3h':'+3 hrs', 'Later/Monthly':'Monthly', '100%':'→ 100%' })[value] || value;
const laneX = index => ((index + .5) / days.length * 100).toFixed(2);
const status = entry => entry.section === 'dpa' ? entry.handoff :
  entry.stalledDays ? `Stalled ${entry.stalledDays}d` : entry.moving ? 'Moving' : 'No step recorded';
const nextText = entry => entry.nextMessage || (entry.track?.key !== 'credit' ? 'No Marketing journey' :
  entry.nextNote ? 'No upcoming Marketing step' : 'No message scheduled');

export function mountPrepRedesign(root, options) {
  const { crm, escape:esc, date, openRecord, openDpa, assignOwner, persist, toast,
    selected = new Set(), selectionChanged = () => {} } = options;
  const views = sectionViews(esc,crm);
  const openLists = new Set();
  let dashboardId, dialogLeadId;
  const workflow = new Set();
  const dayKey = (section, track, day) => [section, track, day].join('|');
  let records = new Map(), buckets = new Map(), input, prior, busy = false;
  root.innerHTML = `<div data-top-priorities></div>
    <div class="phs-root"><header class="phs-heading"><strong>PREP<span>HUB</span></strong><span>Active window · Last 30 days</span></header>
    <div data-sections></div></div><dialog class="ph-dialog" aria-labelledby="ph-dialog-title"></dialog>`;

  const find = selector => root.querySelector(selector);
  const panels = find('[data-sections]'), dialog = find('dialog');
  const top = mountTopPriorities(find('[data-top-priorities]'),{
    escape:esc,fetchSources:options.fetchSources,sectionInfo:sections,shortDay,nextText,phoneActions
  });



  function table(entries, key, agents) {
    const all = entries.length > 0 && entries.every(entry => selected.has(entry.lead.id));
    const headings = ['Name','Phone','Engagement','Tracks','Days in system','Status','Move','Owner'];
    return `<div class="tk phs-table"><table><thead><tr><th scope="col"><input type="checkbox" data-all="${key}" aria-label="Select leads" ${all?'checked':''}></th>
      ${headings.map(title=>`<th scope="col">${title}</th>`).join('')}</tr></thead><tbody>${entries.map(entry=>
        views.row(entry,phoneActions(entry.lead.phone,esc),ownerButton(entry,agents,esc),selected.has(entry.lead.id),sections,options.readonly)
      ).join('') || '<tr><td colspan="9">No leads in this section.</td></tr>'}</tbody></table></div>`;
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
    const {customers,buyers,templates,journey,contact,agents=[],ready=true,unavailable,
      evidence,complete,now=Date.now()} = input;
    const buyerMap = new Map(buyers.map(buyer => [buyer.dbId,buyer]));
    const templateMap = new Map(templates.map(template=>[template.id,template]));
    const entries = customers.filter(lead=>lead.dbId && !lead.archived && !lead.purging &&
      (complete ? evidence.has(lead.dbId) : lead.assessment?.manychat?.is_test !== true &&
        lead.assessment?.owner_test !== true && lead.assessment?.test_cohort?.is_test !== true)).map(lead=>{
      const facts = evidence.get(lead.dbId) || {actions:{},deliveries:[]};
      const touch = contact(lead);
      const delivery = journey.get(lead.dbId);
      const base = prepEntry(lead,buyerMap.get(lead.dbId),crm,templateMap,delivery,touch,now);
      const entry = sectionEntry(base,crm,touch,delivery,facts,now);
      entry.archive = archiveWhen(lead.intakeCreatedAt,now,facts,complete);
      return entry;
    });
    const active = entries.filter(entry=>!entry.archive);
    records = new Map(active.map(entry=>[entry.lead.id,entry]));
    const priority = active.filter(entry=>entry.section!=='dpa' && (entry.stalledDays || !entry.lastTouch) &&
      entry.priorityKey!==entry.lead.crmPriorityDone).sort(worstFirst);
    top({all:active,priority,now,ready});
    agentUi.setAgents(agents);
    const snapshot = JSON.stringify([unavailable,complete,agents,[...selected],entries,templates.map(t=>[t.id,t.revision])]);
    if (!force && snapshot === prior) return;
    prior = snapshot;
    buckets = new Map();

    // Preserve the existing Marketing workflow view.
    const messages = new Map();
    for (const template of templates) {
      const column = dayColumn(template.day_label);
      if (!column || template.channel === 'note') continue;
      if (!messages.has(column)) messages.set(column,[]);
      messages.get(column).push(template.label || template.subject);
    }
    panels.innerHTML = `${!complete && ready?'<p class="phs-data-status" role="status">Some engagement and delivery evidence is unavailable. Archive counts are pending.</p>':''}${sections.map(({key,title,color,note})=>{
      const list = active.filter(entry=>entry.section===key);
      return `<section class="pn phs-section" data-ph-section="${key}" style="--gc:${color}">
        <header class="phs-section-header"><h2><i></i>${title} <span>${list.length}</span></h2><small>${note}</small></header>
        ${views.overview(list,key)}
        <details class="phs-all-leads" data-lead-list="${key}" ${openLists.has(key)?'open':''}>
          <summary>All leads <span>${list.length}</span></summary>${table(list,key,agents)}</details>
        ${key==='dpa'?'':`<button type="button" class="phs-workflow" data-view-mode="wf" aria-expanded="${workflow.has(key)}">Nurture Workflow</button>
          ${workflow.has(key)?renderWorkflow(list,key,messages,unavailable):''}`}</section>`;
    }).join('')}
      <section class="phs-archive" aria-label="Archive"><h2>Archive</h2><div class="phs-months">${archiveMonths(now,entries).map(month=>
        `<div><span>${month.label}</span><b>${complete?month.count:'—'}</b></div>`).join('')}</div></section>`;
    syncChecks();
    refreshDashboard();
    if (dialog.open && dialogLeadId && records.has(dialogLeadId)) showLead(records.get(dialogLeadId));
  }

  const dashboardBody = (entry,headingId=`ph-dashboard-${entry.lead.id}`) => views.dashboard(entry,input.templates,input.now ?? Date.now(),
    {headingId:esc(headingId),complete:input.complete,assignmentHistory:options.assignmentHistory,canRecord:!options.readonly && input.complete});

  function refreshDashboard() {
    for (const row of panels.querySelectorAll('[data-dashboard-for]')) {
      const isOpen = row.dataset.dashboardFor === dashboardId && records.has(dashboardId);
      if (!isOpen && row.hidden) continue;
      row.hidden = !isOpen;
      row.previousElementSibling.querySelector('[data-dashboard]').setAttribute('aria-expanded',String(isOpen));
      row.cells[0].innerHTML = isOpen ? dashboardBody(records.get(dashboardId)) : '';
    }
  }

  const show = (color, body) => {
    dialog.innerHTML = `<div class="tc" style="--c:${color}"><button type="button" class="x" data-close aria-label="Close">✕</button>${body}</div>`;
    if (!dialog.open) dialog.showModal();
  };

  const agentUi = mountAgentDialogs(root,{escape:esc,show,dialog,saveAgent:options.saveAgent,assignAgent:options.assignAgent,install:options.install});

  function showLead(entry) {
    if (!entry) return;
    dialogLeadId = entry.lead.id;
    show('var(--navy)',dashboardBody(entry,'ph-dialog-title'));
  }

  dialog.addEventListener('close',()=>{dialogLeadId=undefined;});
  panels.addEventListener('toggle',event=>{
    const key = event.target.dataset.leadList;
    if (key) {
      if (event.target.open) openLists.add(key);
      else openLists.delete(key);
    }
  },true);

  async function save(entry,type,value,control) {
    if (!entry || busy || options.readonly) return;
    busy = true;
    if (control) control.disabled = true;
    try {
      await persist(entry,type,value);

    }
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
      if (event.target===dialog) dialog.close();
      return;
    }
    const { open, dashboard, viewMode, record, owner, dpa, more, done, assign, moveDestination, lead, agentAction } = button.dataset;
    const key = button.closest('[data-ph-section]')?.dataset.phSection;
    if (viewMode) {
      if (workflow.has(key)) workflow.delete(key); else workflow.add(key);
      render(true);
      find(`[data-ph-section="${key}"] [data-view-mode]`)?.focus();
    }
    if (open) showLead(records.get(open));
    if (dashboard) {
      dashboardId = dashboardId===dashboard ? undefined : dashboard;
      refreshDashboard();
    }
    if (assign) {
      dialogLeadId=undefined;
      agentUi.owner(records.get(assign));
    }
    if (moveDestination) void save(records.get(lead),'group',moveDestination,button);
    if (agentAction) void save(records.get(lead),'agent-contact',Number(agentAction),button);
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
  return data => { input=data; render(); };
}
