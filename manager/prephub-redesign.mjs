import { archiveCandidate, archiveMonths, archiveWhen, createdLabel, handoffStages, sectionEntry, summarizeCohort } from './prephub-sections-model.mjs?v=5';
import { sectionViews } from './prephub-sections.mjs?v=5';
import { prepEntry, worstFirst } from './prephub-redesign-model.mjs';
import { mountTopPriorities } from './prephub-top-priorities.mjs?v=4';
import { mountAgentDialogs, ownerButton, phoneActions } from './prephub-agent-ui.mjs?v=3';

const sections = [
  { key:'new', title:'New / Not Engaged', color:'var(--red)', note:'Awaiting first PrepHub login.' },
  { key:'preparation', title:'Engaged / Preparation', color:'var(--blue)', note:'Preparing in PrepHub.' },
  { key:'dpa', title:'DPA Ready - Handoff', color:'var(--green)', note:'Review handoffs to the DPA Department.' }
];

const shortDay = value => ({ 'Day 0 +3h':'+3 hrs', 'Later/Monthly':'Monthly', '100%':'→ 100%' })[value] || value;
const nextText = entry => entry.nextMessage || (entry.track?.key !== 'credit' ? 'No Marketing journey' :
  entry.nextNote ? 'No upcoming Marketing step' : 'No message scheduled');

export function mountPrepRedesign(root, options) {
  const { crm, escape:esc, openRecord, openDpa, assignOwner, persist, toast,
    selected = new Set(), selectionChanged = () => {} } = options;
  const views = sectionViews(esc,crm);
  const openLists = new Set();
  let dashboardId, dialogLeadId;
  let records = new Map(), input, prior, priorArchive, busy = false;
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
    const headings = ['Name','Phone','Engagement',entries[0].section === 'dpa' ? 'Handoff stage' : 'Tracks','Days in system','Status','Move','Owner'];
    return `<div class="tk phs-table"><table><thead><tr><th scope="col"><input type="checkbox" data-all="${key}" aria-label="Select leads" ${all?'checked':''}></th>
      ${headings.map(title=>`<th scope="col">${title}</th>`).join('')}</tr></thead><tbody>${entries.map(entry=>
        views.row(entry,phoneActions(entry.lead.phone,esc),ownerButton(entry,agents,esc),selected.has(entry.lead.id))
      ).join('') || '<tr><td colspan="9">No leads in this section.</td></tr>'}</tbody></table></div>`;
  }

  function render() {
    if (!input) return;
    const {customers,buyers,templates,journey,contact,agents=[],ready=true,
      evidence,archived=[],complete,previewSchemaPending,now=Date.now()} = input;
    const range = top.selectedRange(now);
    if (!complete) {
      records = new Map();
      prior = undefined;
      top.paint(null, []);
      options.setCount?.(null);
      options.setArchiveCount?.(null);
      options.archiveRoot.textContent = ready ? 'Live Archive data is unavailable.' : 'Loading Archive…';
      priorArchive = undefined;
      panels.innerHTML = ready && !complete
        ? '<p class="phs-data-status" role="status">Live PrepHub data is unavailable.</p>' : '';
      return;
    }
    const buyerMap = new Map(buyers.map(buyer => [buyer.dbId,buyer]));
    const templateMap = new Map(templates.map(template => [template.id,template]));
    const leads = new Map(customers.map(lead => [lead.dbId,lead]));
    const archive = archived.flatMap(item => {
      const lead = leads.get(item.id);
      return lead ? [{lead,archive:item.archive_day}] : [];
    });
    const entries = [];
    for (const facts of evidence.values()) {
      if (!leads.has(facts.id)) continue;
      const inRange = range && facts.intake_day >= range.from && facts.intake_day <= range.through;
      if (!inRange && !archiveCandidate(facts,now)) continue;
      const lead = leads.get(facts.id);
      const touch = contact(lead);
      const delivery = journey.get(lead.dbId);
      const base = prepEntry(lead,buyerMap.get(lead.dbId),crm,templateMap,delivery,touch,now);
      const entry = sectionEntry(base,crm,touch,delivery,facts,now,range);
      entry.archive = archiveWhen(lead.intakeCreatedAt,now,facts,entry.section);
      if (entry.archive) archive.push(entry);
      if (inRange) entries.push(entry);
    }
    paintArchive(archive,now,previewSchemaPending);
    const summary = summarizeCohort(entries);
    const active = entries.filter(entry=>!entry.archive);
    records = new Map(active.map(entry=>[entry.lead.id,entry]));
    const priority = active.filter(entry=>entry.section!=='dpa' && (entry.stalledDays || !entry.lastAction) &&
      !entry.priorityDone).sort(worstFirst);
    top.paint(range ? summary : null, priority);
    options.setCount?.(range ? summary.total : null);
    agentUi.setAgents(agents);
    const snapshot = JSON.stringify([Boolean(range),previewSchemaPending,agents,[...selected],entries.map(entry=>[entry,[...entry.checks]]),templates.map(t=>[t.id,t.revision])]);
    if (snapshot === prior) return;
    prior = snapshot;
    panels.innerHTML = !range ? '' : sections.map(({key,title,color,note})=>{
      const list = summary.groups[key];
      const stageGroups = key === 'dpa' ? handoffStages.map(stage => ({
        ...stage,entries:list.filter(entry => entry.handoffProgress.stage === stage.key)
      })) : [];
      return `<section class="pn phs-section" data-ph-section="${key}" style="--gc:${color}">
        <header class="phs-section-header"><h2><i></i>${title} <span>${list.length}</span></h2><small>${note}</small></header>
        ${views.overview(list,key,stageGroups)}
        ${key === 'dpa' && previewSchemaPending ? '<p class="phs-data-status">Preview uses the current live database. New milestone records require the handoff migration.</p>' : ''}
        ${key === 'dpa' ? handoffLists(stageGroups,list.length,agents) : leadList(list,key,agents)}
      </section>`;
    }).join('');
    syncChecks();
    refreshDashboard();
    if (dialog.open && dialogLeadId) {
      if (records.has(dialogLeadId)) showLead(records.get(dialogLeadId));
      else dialog.close();
    }
  }

  function leadList(list, key, agents, title='All leads') {
    return `<details class="phs-all-leads" data-lead-list="${key}" ${openLists.has(key)?'open':''}>
      <summary>${title} <span>${list.length}</span></summary>${list.length ? table(list,key,agents) : '<p class="phs-empty-list">No leads in this section.</p>'}</details>`;
  }

  function handoffLists(groups, total, agents) {
    return `<details class="phs-all-leads" data-lead-list="dpa" ${openLists.has('dpa')?'open':''}>
      <summary>All leads <span>${total}</span></summary>
      <div class="phs-handoff">${groups.map(({key,title,entries}) => leadList(entries,key,agents,title)).join('')}</div></details>`;
  }

  function paintArchive(entries, now, previewSchemaPending) {
    options.setArchiveCount?.(entries.length);
    const months = archiveMonths(entries,now);
    const html = `<section class="phs-archive" aria-labelledby="prep-archive-title">
      <h2 id="prep-archive-title">Archived leads <span>${entries.length}</span></h2>
      ${previewSchemaPending ? '<p class="phs-data-status">Preview shows automatic archives. Manually archived records require the handoff migration.</p>' : ''}
      <div class="phs-months" aria-label="Archive totals for the last 12 calendar months">${months.map(month =>
        `<div><span>${month.label}</span><b>${month.count}</b></div>`).join('')}</div>
      ${entries.length ? `<ul class="phs-archived-leads">${entries.sort((a,b) => b.archive.localeCompare(a.archive) ||
        a.lead.name.localeCompare(b.lead.name)).map(({lead,archive}) =>
          `<li><strong>${esc(lead.name)}</strong><span>${esc(lead.nurtureState || 'Unknown state')}</span>
          <time datetime="${esc(archive)}">${esc(createdLabel(archive + 'T12:00:00Z'))}</time></li>`).join('')}</ul>`
        : '<p>No archived leads.</p>'}</section>`;
    if (html !== priorArchive) {
      options.archiveRoot.innerHTML = html;
      priorArchive = html;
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

  const show = (color, body, sheet = false) => {
    dialog.classList.toggle('ph-action-sheet',sheet);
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
      if (control?.closest("dialog") && (type === "group" || type === "handoff-move")) dialog.close();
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
    const { open, dashboard, record, owner, dpa, done, assign, move, moveDestination, handoffMove, handoffEvent, lead, agentAction } = button.dataset;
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
          `<button type="button" data-move-destination="${section.key}" data-lead="${esc(move)}" ${options.readonly?'disabled':''}>Move to ${esc(section.title)}</button>`).join('')}</div>
        ${entry.section === 'dpa' ? `<h4>Handoff stage</h4><div class="ph-agent-choices">${handoffStages
          .filter(stage => stage.key !== entry.handoffProgress.stage).map(stage =>
            `<button type="button" data-handoff-move="${stage.key}" data-lead="${esc(move)}" ${options.readonly?'disabled':''}>${stage.title}</button>`).join('')}</div>` : ''}`,true);
    }
    if (moveDestination) void save(records.get(lead),'group',moveDestination,button);

    if (handoffMove) void save(records.get(lead),'handoff-move',handoffMove,button);
    if (handoffEvent) void save(records.get(lead),'handoff-event',handoffEvent,button);
    if (agentAction) void save(records.get(lead),'agent-contact',Number(agentAction),button);
    if (done) void save(records.get(done),'done',null,button);
    if (button.hasAttribute('data-close')) dialog.close();
    if (record) { dialog.close(); openRecord(record); }
    if (owner) assignOwner(owner);
    if (dpa) { dialog.close(); openDpa(dpa); }
  });
  return data => { input=data; render(); };
}
