import { archiveMonths, archiveWhen, createdLabel, handoffStages, sectionEntry, summarizeCohort } from './prephub-sections-model.mjs?v=4';
import { sectionViews } from './prephub-sections.mjs?v=4';
import { prepEntry, worstFirst } from './prephub-redesign-model.mjs';
import { mountTopPriorities } from './prephub-top-priorities.mjs?v=4';
import { mountAgentDialogs, ownerButton, phoneActions } from './prephub-agent-ui.mjs?v=2';

const sections = [
  { key:'new', title:'New / Not Engaged', color:'var(--red)', note:'Awaiting first PrepHub login.' },
  { key:'preparation', title:'Engaged / Preparation', color:'var(--blue)', note:'Preparing in PrepHub.' },
  { key:'dpa', title:'DPA Ready - Handoff', color:'var(--green)', note:'Review handoffs to the DPA Department.' }
];

const shortDay = value => ({ 'Day 0 +3h':'+3 hrs', 'Later/Monthly':'Monthly', '100%':'→ 100%' })[value] || value;
const nextText = entry => entry.nextMessage || (entry.track?.key !== 'credit' ? 'No Marketing journey' :
  entry.nextNote ? 'No upcoming Marketing step' : 'No message scheduled');

export function mountPrepRedesign(root, options) {
  const { crm, escape:esc, date, openRecord, openDpa, assignOwner, persist, toast,
    selected = new Set(), selectionChanged = () => {} } = options;
  const views = sectionViews(esc,crm);
  const openLists = new Set();
  const archiveRoot = options.archiveRoot;
  let archivedRecords = new Map(), archiveSnapshot;
  let dashboardId, dialogLeadId;
  let records = new Map(), input, prior, busy = false;
  root.innerHTML = `<div data-top-priorities></div>
    <div class="phs-root"><header class="phs-heading"><strong>PREP<span>HUB</span></strong></header>
    <div data-sections></div></div><dialog class="ph-dialog" aria-labelledby="ph-dialog-title"></dialog>`;

  const find = selector => root.querySelector(selector);
  const panels = find('[data-sections]'), dialog = find('dialog');
  const top = mountTopPriorities(find('[data-top-priorities]'),{
    escape:esc,onRangeChange:render,sectionInfo:sections,shortDay,nextText,phoneActions
  });

  function table(entries, key, agents) {
    const all = entries.length > 0 && entries.every(entry => selected.has(entry.lead.id));
    const headings = ['Name','Phone','Engagement','Tracks','Days in system','Status','Move','Owner'];
    return `<div class="tk phs-table"><table><thead><tr><th scope="col"><input type="checkbox" data-all="${key}" aria-label="Select leads" ${all?'checked':''}></th>
      ${headings.map(title=>`<th scope="col">${title}</th>`).join('')}</tr></thead><tbody>${entries.map(entry=>
        views.row(entry,phoneActions(entry.lead.phone,esc),ownerButton(entry,agents,esc),selected.has(entry.lead.id),sections,options.readonly)
      ).join('') || '<tr><td colspan="9">No leads in this section.</td></tr>'}</tbody></table></div>`;
  }

  function renderArchive(entries, now, unavailable = false) {
    if (!archiveRoot) return;
    const snapshot = JSON.stringify([unavailable,entries.map(entry=>[entry.lead.id,entry.lead.name,entry.archive]),new Date(now).getUTCMonth()]);
    if (archiveSnapshot === snapshot) return;
    archiveSnapshot = snapshot;
    archivedRecords = new Map(entries.map(entry=>[entry.lead.id,entry]));
    options.setArchiveCount?.(unavailable ? null : entries.length);
    if (unavailable) {
      archiveRoot.innerHTML = '<p role="status">Live archive data is unavailable.</p>';
      return;
    }
    archiveRoot.innerHTML = `<section class="phs-archive" aria-label="PrepHub archived leads">
      <h2>Archived leads <span>${entries.length}</span></h2>
      <div class="phs-months" aria-label="Last 12 months">${archiveMonths(entries,now).map(month=>
        `<div><span>${month.label}</span><b>${month.count}</b></div>`).join('')}</div>
      <ul class="phs-archive-list">${entries.map(({lead,archive})=>
        `<li><button type="button" data-archive-record="${esc(lead.id)}">${esc(lead.name)}</button>
          <span>Archived ${esc(createdLabel(archive+'T12:00:00Z'))}</span></li>`).join('') || '<li>No archived leads.</li>'}</ul>
      </section>`;
  }

  archiveRoot?.addEventListener('click',event=>{
    const id = event.target.closest('[data-archive-record]')?.dataset.archiveRecord;
    if (id && archivedRecords.has(id)) openRecord(id);
  });

  function handoffBoard(entries) {
    return `<div class="phs-handoff" aria-label="DPA handoff stages">${handoffStages.map(({key,label})=>{
      const stage = entries.filter(entry=>entry.handoffStage.stage===key);
      return `<section class="phs-handoff-stage" aria-label="${label}">
        <h3>${label} <span aria-label="${stage.length} leads">${stage.length}</span></h3>
        <ul>${stage.map(({lead,handoffStage})=>`<li>
          <button class="phs-handoff-lead" type="button" data-open="${esc(lead.id)}">${esc(lead.name)}</button>
          <button type="button" data-handoff-move="${esc(lead.id)}" aria-label="Move ${esc(lead.name)}" ${options.readonly?'disabled':''}>Move</button>
          ${key==='application'&&!handoffStage.submitted?'<small>Awaiting submission</small>':''}</li>`).join('') || '<li class="phs-handoff-empty">No leads</li>'}</ul>
      </section>`;
    }).join('')}</div>`;
  }

  function render() {
    if (!input) return;
    const {customers,buyers,templates,journey,contact,agents=[],ready=true,
      evidence,complete,now=Date.now()} = input;
    const range = top.selectedRange(now);
    if (!range || !complete) {
      if (!complete) renderArchive([],now,true);
      records = new Map();
      prior = undefined;
      top.paint(null, []);
      options.setCount?.(null);
      panels.innerHTML = ready && !complete
        ? '<p class="phs-data-status" role="status">Live PrepHub data is unavailable.</p>' : '';
      return;
    }
    const buyerMap = new Map(buyers.map(buyer => [buyer.dbId,buyer]));
    const templateMap = new Map(templates.map(template => [template.id,template]));
    const leads = new Map(customers.map(lead => [lead.dbId,lead]));
    const all = [...evidence.values()].filter(facts=>leads.has(facts.id)).map(facts=>{
      const lead = leads.get(facts.id);
      const touch = contact(lead);
      const delivery = journey.get(lead.dbId);
      const base = prepEntry(lead,buyerMap.get(lead.dbId),crm,templateMap,delivery,touch,now);
      const entry = sectionEntry(base,crm,touch,delivery,facts,now,range);
      entry.archive = archiveWhen(lead.intakeCreatedAt,now,facts,entry.section);
      return entry;
    });
    const archived = all.filter(entry=>entry.archive);
    for (const lead of customers) {
      if (lead.archivedAt && !lead.deletedAt && !lead.purging) {
        archived.push({lead,archive:new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(lead.archivedAt))});
      }
    }
    renderArchive(archived.sort((a,b)=>b.archive.localeCompare(a.archive) || a.lead.name.localeCompare(b.lead.name)),now);
    const entries = all.filter(({evidence})=>evidence.intake_day >= range.from && evidence.intake_day <= range.through);
    const summary = summarizeCohort(entries);
    const active = entries.filter(entry=>!entry.archive);
    records = new Map(active.map(entry=>[entry.lead.id,entry]));
    const priority = active.filter(entry=>entry.section!=='dpa' && (entry.stalledDays || !entry.lastAction) &&
      !entry.priorityDone).sort(worstFirst);
    top.paint(summary, priority);
    options.setCount?.(summary.total);
    agentUi.setAgents(agents);
    const snapshot = JSON.stringify([agents,[...selected],entries.map(entry=>[entry,[...entry.checks]]),templates.map(t=>[t.id,t.revision])]);
    if (snapshot === prior) return;
    prior = snapshot;
    panels.innerHTML = `${sections.map(({key,title,color,note})=>{
      const list = summary.groups[key];
      return `<section class="pn phs-section" data-ph-section="${key}" style="--gc:${color}">
        <header class="phs-section-header"><h2><i></i>${title} <span>${list.length}</span></h2><small>${note}</small></header>
        ${views.overview(list,key)}
        ${key==='dpa'?handoffBoard(list):''}
        <details class="phs-all-leads" data-lead-list="${key}" ${openLists.has(key)?'open':''}>
          <summary>All leads <span>${list.length}</span></summary>${table(list,key,agents)}</details>
      </section>`;
    }).join('')}`;
    syncChecks();
    refreshDashboard();
    if (dialog.open && dialogLeadId) {
      if (records.has(dialogLeadId)) showLead(records.get(dialogLeadId));
      else dialog.close();
    }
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
      if (control?.closest("dialog") && ['group','handoff'].includes(type)) dialog.close();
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
    const { open, dashboard, record, owner, dpa, done, assign, move, moveDestination, lead, agentAction } = button.dataset;
    if (open) showLead(records.get(open));
    if (dashboard) {
      dashboardId = dashboardId===dashboard ? undefined : dashboard;
      refreshDashboard();
    }
    if (assign) {
      dialogLeadId=undefined;
      agentUi.owner(records.get(assign));
    }
    if (move && records.has(move)) {
      const entry = records.get(move);
      dialogLeadId = undefined;
      show('var(--navy)', `<small>${esc(entry.lead.name)}</small><h3 id="ph-dialog-title">Move lead</h3>
        <div class="ph-agent-choices">${sections.filter(section=>section.key!==entry.section).map(section=>
          `<button type="button" data-move-destination="${section.key}" data-lead="${esc(move)}" ${options.readonly?'disabled':''}>Move to ${esc(section.title)}</button>`).join('')}</div>`);
    }
    const {handoffMove,handoffDestination} = button.dataset;
    if (handoffMove && records.has(handoffMove)) {
      const entry = records.get(handoffMove);
      dialogLeadId = undefined;
      show('var(--navy)', `<small>${esc(entry.lead.name)}</small><h3 id="ph-dialog-title">Move handoff stage</h3>
        <div class="ph-agent-choices">${handoffStages.filter(stage=>stage.key!==entry.handoffStage.stage).map(stage=>
          `<button type="button" data-handoff-destination="${stage.key}" data-lead="${esc(handoffMove)}">${stage.label}</button>`).join('')}</div>`);
    }
    if (handoffDestination) void save(records.get(lead),'handoff',handoffDestination,button);
    if (moveDestination) void save(records.get(lead),'group',moveDestination,button);

    if (agentAction) void save(records.get(lead),'agent-contact',Number(agentAction),button);
    if (done) void save(records.get(done),'done',null,button);
    if (button.hasAttribute('data-close')) dialog.close();
    if (record) { dialog.close(); openRecord(record); }
    if (owner) assignOwner(owner);
    if (dpa) { dialog.close(); openDpa(dpa); }
  });
  return data => { input=data; render(); };
}
