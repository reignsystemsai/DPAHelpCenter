import { archiveMonths, archiveWhen, arrivedLabel, sectionEntry, summarizeCohort } from './prephub-sections-model.mjs?v=6';
import { sectionViews } from './prephub-sections.mjs?v=16';
import { prepEntry, worstFirst } from './prephub-redesign-model.mjs';
import { mountTopPriorities } from './prephub-top-priorities.mjs?v=8';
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
  const { crm, escape:esc, date, openRecord, openDpa, assignOwner, persist, toast,
    selected = new Set(), selectionChanged = () => {} } = options;
  const views = sectionViews(esc,crm);
  const openLists = new Set();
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
    const headings = ['Name','Credit','Phone','Engagement',key==='dpa'?'Handoff':'Tracks','Days in system','Status','Move','Owner'];
    return `<div class="tk phs-table"><table><thead><tr><th scope="col"><input type="checkbox" data-all="${key}" aria-label="Select leads" ${all?'checked':''}></th>
      ${headings.map(title=>`<th scope="col">${title}</th>`).join('')}</tr></thead><tbody>${entries.map(entry=>
        views.row(entry,phoneActions(entry.lead.phone,esc),ownerButton(entry,agents,esc),selected.has(entry.lead.id),sections,options.readonly)
      ).join('') || '<tr><td colspan="10">No leads in this section.</td></tr>'}</tbody></table></div>`;
  }

  function render() {
    if (!input) return;
    const {customers,buyers,templates,journey,contact,agents=[],ready=true,
      evidence,complete,now=Date.now()} = input;
    const range = top.selectedRange(now);
    if (!range || !complete) {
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
    const entries = [...evidence.values()].filter(facts =>
      facts.intake_day >= range.from && facts.intake_day <= range.through && leads.has(facts.id) && (globalThis.mbInLocation?.(facts.id) ?? true)).map(facts=>{
      const lead = leads.get(facts.id);
      const touch = contact(lead);
      const delivery = journey.get(lead.dbId);
      const base = prepEntry(lead,buyerMap.get(lead.dbId),crm,templateMap,delivery,touch,now);
      const entry = sectionEntry(base,crm,touch,delivery,facts,now,range);
      entry.archive = archiveWhen(lead.intakeCreatedAt,now,facts,entry.section);
      return entry;
    });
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
        <details class="phs-all-leads" data-lead-list="${key}" ${openLists.has(key)?'open':''}>
          <summary>All leads <span>${list.length}</span></summary>${table(list,key,agents)}</details>
      </section>`;
    }).join('')}`;
    if (options.archiveRoot && !window.mbArchivePage) {
      const archived = summary.groups.archive;
      options.archiveRoot.innerHTML = `<section class="pn phs-archive" aria-label="Archive"><h2>Archive <span>${archived.length}</span></h2>
        <small>New leads with no engagement 30 days after they came in. Uses the PrepHub date range.</small>
        <div class="phs-months">${archiveMonths(archived).map(month=>
          `<div><span>${month.label}</span><b>${month.count}</b></div>`).join('')}</div>
        <div class="tk phs-table"><table><thead><tr><th scope="col">Name</th><th scope="col">Phone</th><th scope="col">Came in</th><th scope="col">Archived</th></tr></thead><tbody>${archived.map(entry=>
          `<tr><td>${esc(entry.lead.name)}</td><td>${phoneActions(entry.lead.phone,esc)}</td><td>${esc(arrivedLabel(entry.lead.intakeCreatedAt))}</td><td>${esc(entry.archive)}</td></tr>`).join('')
          || '<tr><td colspan="4">No archived leads in this date range.</td></tr>'}</tbody></table></div></section>`;
    }
    syncChecks();
    refreshDashboard();
    if (dialog.open && dialogLeadId) {
      if (records.has(dialogLeadId)) showLead(records.get(dialogLeadId));
      else dialog.close();
    }
  }

  const dashboardBody = (entry,headingId=`ph-dashboard-${entry.lead.id}`) => views.dashboard(entry,input.templates,input.now ?? Date.now(),
    {headingId:esc(headingId),complete:input.complete,assignmentHistory:options.assignmentHistory,communications:options.communications?.(entry.lead.dbId),canRecord:!options.readonly && input.complete});

  function refreshDashboard() {
    for (const row of panels.querySelectorAll('[data-dashboard-for]')) {
      const isOpen = row.dataset.dashboardFor === dashboardId && records.has(dashboardId);
      if (!isOpen && row.hidden) continue;
      row.hidden = !isOpen;
      row.previousElementSibling.querySelector('[data-dashboard]').setAttribute('aria-expanded',String(isOpen));
      row.cells[0].innerHTML = isOpen ? dashboardBody(records.get(dashboardId)) : '';
    }
  }

  const show = (color, body, extra = '') => {
    dialog.innerHTML = `<div class="tc ${extra}" style="--c:${color}"><button type="button" class="x" data-close aria-label="Close">✕</button>${body}</div>`;
    if (!dialog.open) dialog.showModal();
  };

  const agentUi = mountAgentDialogs(root,{escape:esc,show,dialog,saveAgent:options.saveAgent,assignAgent:options.assignAgent,install:options.install});

  function showLead(entry) {
    if (!entry) return;
    dialogLeadId = entry.lead.id;
    show('var(--navy)',dashboardBody(entry,'ph-dialog-title'),'tc-lead');
  }

  // Engagement always starts collapsed; it opens alone, mid-screen, over a blurred background.
  function openEngagement(button) {
    const list = button.closest('.phs-card')?.querySelector('template[data-engagement-list]');
    if (!list) return;
    closeEngagement();
    const pop = document.createElement('div');
    pop.className = 'phs-eng-pop';
    pop.innerHTML = `<div class="phs-actions" role="dialog" aria-modal="true" aria-label="Engagement"><button type="button" class="phs-eng-close" data-engagement-close aria-label="Close engagement">✕</button>${list.innerHTML}</div>`;
    pop.addEventListener('click', event => { if (event.target === pop) closeEngagement(); });
    dialog.append(pop);
    dialog.classList.add('phs-eng-active');
  }
  function closeEngagement() {
    dialog.querySelector('.phs-eng-pop')?.remove();
    dialog.classList.remove('phs-eng-active');
  }
  dialog.addEventListener('cancel', event => {
    if (dialog.querySelector('.phs-eng-pop')) { event.preventDefault(); closeEngagement(); }
  });
  dialog.addEventListener('close',()=>{dialogLeadId=undefined;closeEngagement();});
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
      if (control?.closest("dialog") && type === "group") dialog.close();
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
    if (dashboard) showLead(records.get(dashboard));
    if (button.hasAttribute('data-engagement')) openEngagement(button);
    if (button.hasAttribute('data-engagement-close')) closeEngagement();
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
