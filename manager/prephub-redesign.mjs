import { archiveMonths, archiveWhen, sectionEntry } from './prephub-sections-model.mjs?v=2';
import { sectionViews } from './prephub-sections.mjs?v=2';
import { prepEntry, worstFirst } from './prephub-redesign-model.mjs';
import { mountTopPriorities } from './prephub-top-priorities.mjs?v=2';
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
  let dashboardId, dialogLeadId;
  let records = new Map(), input, prior, busy = false;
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

  function render() {
    const {customers,buyers,templates,journey,contact,agents=[],ready=true,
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
    const snapshot = JSON.stringify([complete,agents,[...selected],entries,templates.map(t=>[t.id,t.revision])]);
    if (snapshot === prior) return;
    prior = snapshot;
    panels.innerHTML = `${!complete && ready?'<p class="phs-data-status" role="status">Some engagement and delivery evidence is unavailable. Archive counts are pending.</p>':''}${sections.map(({key,title,color,note})=>{
      const list = active.filter(entry=>entry.section===key);
      return `<section class="pn phs-section" data-ph-section="${key}" style="--gc:${color}">
        <header class="phs-section-header"><h2><i></i>${title} <span>${list.length}</span></h2><small>${note}</small></header>
        ${views.overview(list,key)}
        <details class="phs-all-leads" data-lead-list="${key}" ${openLists.has(key)?'open':''}>
          <summary>All leads <span>${list.length}</span></summary>${table(list,key,agents)}</details>
      </section>`;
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
    const { open, dashboard, record, owner, dpa, done, assign, moveDestination, lead, agentAction } = button.dataset;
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
    if (button.hasAttribute('data-close')) dialog.close();
    if (record) { dialog.close(); openRecord(record); }
    if (owner) assignOwner(owner);
    if (dpa) { dialog.close(); openDpa(dpa); }
  });
  return data => { input=data; render(); };
}
