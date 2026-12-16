import { actions, createdLabel, creditMarkers, handoffStages, meter, percent } from './prephub-sections-model.mjs?v=5';
import { contactNumber } from './prephub-agent-ui.mjs?v=3';

const letters = {credit:'C',income:'I',employment:'J',taxes:'T'};
const bar = (value,label) => `<div class="phs-bar" role="progressbar" aria-label="${label}" aria-valuenow="${Math.round(value)}"><i style="width:${value}%"></i></div>`;
const status = entry => entry.stalled ? `Stalled ${entry.stalled}d` : 'Moving';
const badge = entry => `<span class="phs-badge${entry.stalled?' phs-stalled':''}">${status(entry)}</span>`;
const engagementCounts = entry => entry.section === 'dpa'
  ? {done:entry.handoffProgress.completedInRange, possible:handoffStages.length, unit:'milestones'}
  : {done:entry.checks.size, possible:actions.length, unit:'actions'};
const engagement = ({done,possible,unit}) => `${percent(meter(done,possible))} · ${done} of ${possible} ${unit}`;
const stageTitle = key => handoffStages.find(stage => stage.key === key)?.title;

export function sectionViews(esc, crm) {
  const bubble = (track, on) => `<span tabindex="0" class="phs-bubble${on?'':' phs-off'}" aria-label="${esc(track.label)}${on?'':' (inactive)'}"><span aria-hidden="true">${letters[track.key]}</span><span class="phs-tooltip" aria-hidden="true">${esc(track.label)}</span></span>`;
  const field = (name,value) => `<div class="phs-field"><span>${name}</span><strong>${esc(value)}</strong></div>`;

  function ringCard(title, entries, counts = '', stage = '') {
    const moving = entries.filter(entry => !entry.stalled).length;
    const fraction = meter(moving,entries.length);
    return `<div class="phs-ring-card"${stage ? ` data-handoff-card="${stage}"` : ''}>
      <div class="phs-ring" style="--fraction:${fraction}%"><strong>${entries.length}</strong></div>
      <div><strong>${esc(title)}</strong><small>${moving} moving · ${entries.length-moving} stalled</small></div>${counts}</div>`;
  }

  function overview(list, key, stageGroups = []) {
    const handoff = key === 'dpa';
    const completed = list.reduce((total,entry) => total+engagementCounts(entry).done,0);
    const possible = list.length * (handoff ? handoffStages.length : actions.length);
    const value = meter(completed,possible);
    const subgroups = [
      ['Logged in',entry => entry.logged],
      ['Working in PrepHub',(entry,track) => entry.evidence.tracks?.[track]?.working],
      ['Responded to track',(entry,track) => entry.evidence.tracks?.[track]?.responded]
    ];
    const cards = handoff
      ? stageGroups.map(({key,title,entries}) => ringCard(title,entries,'',key)).join('')
      : crm.tracks.map(track => {
        const tracked = list.filter(entry => entry.tracks.includes(track));
        const counts = key !== 'preparation' ? '' : `<ul>${subgroups.map(([name,test]) =>
          `<li><span>${name}</span><b>${tracked.filter(entry=>test(entry,track.key)).length}</b></li>`).join('')}</ul>`;
        return ringCard(track.label,tracked,counts);
      }).join('');
    const unit = handoff ? 'milestones' : 'actions';
    const description = handoff ? 'Handoff milestones recorded in this range' : 'Engagement actions recorded in this range';
    return `<div class="phs-meter"><div><strong>Engagement meter</strong><small>${description}</small></div>
      ${bar(value,'Section engagement')}<div class="phs-meter-total"><b>${percent(value)}</b><small>${completed} of ${possible} ${unit}</small></div></div>
      <div class="phs-rings">${cards}</div>`;
  }

  function row(entry, phone, owner, selected) {
    const {lead,days,tracks,trackCount} = entry;
    const id = esc(lead.id);
    const counts = engagementCounts(entry);
    const stage = entry.section === 'dpa' ? stageTitle(entry.handoffProgress.stage) : '';
    const placement = stage
      ? `<td data-column="Handoff stage"><b>${esc(stage)}</b></td>`
      : `<td data-column="Tracks"><div class="phs-track-list">${crm.tracks.map(track=>bubble(track,tracks.includes(track))).join('')}</div>${tracks.length<trackCount?`<small>${trackCount-tracks.length} unidentified</small>`:''}</td>`;
    return `<tr class="phs-lead-row" data-ph-row="${id}"><td><input type="checkbox" data-select="${id}" aria-label="Select ${esc(lead.name)}" ${selected?'checked':''}></td>
      <td data-column="Name"><button type="button" class="op phs-name" data-dashboard="${id}" aria-expanded="false"><span aria-hidden="true">›</span> ${esc(lead.name)}</button></td>
      <td data-column="Phone">${phone}</td><td data-column="Engagement">${bar(meter(counts.done,counts.possible),'Personal engagement')}<small>${engagement(counts)}</small></td>
      ${placement}
      <td data-column="Days in system">${days===null?'Unknown':`<b>Day ${days}</b> <small>· came in ${esc(createdLabel(lead.intakeCreatedAt))}</small>`}
        ${days===null?'':bar(meter(Math.min(days,30),30),'Days in system')}</td>
      <td data-column="Status">${badge(entry)}</td><td data-column="Move"><button type="button" class="phs-move-button" data-move="${id}" aria-label="Move ${esc(lead.name)}">↓ Move</button></td><td data-column="Owner">${owner}</td></tr>
      <tr class="phs-dashboard-row" data-dashboard-for="${id}" hidden><td colspan="9"></td></tr>`;
  }

  function dashboard(entry, templates, now, config) {
    const {lead,days,tracks,trackCount} = entry;
    const phone = contactNumber(lead.phone);
    const today = days === null ? null : Math.min(days,30);
    const markers = tracks.some(track=>track.key==='credit') ? creditMarkers(entry,templates,now) : [];
    const title = esc(lead.name);
    const fields = [
      ['Came in',createdLabel(lead.intakeCreatedAt)],['Days in system',days===null?'Unknown':`${days} of 30 days`],
      ['Readiness',`${percent(entry.score)} · ${trackCount} ${trackCount===1?'track':'tracks'}`],['Status',status(entry)]
    ];
    const axis = [0,2,5,10,14,21,30].map(day=>`<span style="left:${day/30*100}%">Day ${day}</span>`).join('');
    const lanes = tracks.map(track=>{
      const credit = track.key==='credit';
      const message = credit ? (templates.length?'':'Credit · Marketing journey unavailable') : track.label+' · journey not built yet';
      const dots = credit ? markers.map(point=>{
        const state = point.sent ? 'Sent' : 'Coming up';
        const label = `${state} · Day ${point.day} · ${[...point.labels].join(' · ')}`;
        const nearTag = today !== null && Math.abs(point.day-today) <= 3;
        const sharesDay = point.sent === false && markers.some(other=>other.day===point.day && other.sent);
        const offset = nearTag ? (sharesDay ? ' phs-dot-low' : ' phs-dot-high') : sharesDay ? ' phs-dot-high' : '';
        return `<span tabindex="0" class="phs-dot${point.sent?' phs-sent':''}${offset}" style="left:${point.day/30*100}%"
          aria-label="${esc(label)}"><span class="phs-tooltip" aria-hidden="true">${esc(label)}</span></span>`;
      }).join('') : '';
      return `<div class="phs-lane">${bubble(track,true)}<div class="phs-rail">
        ${message?`<small class="phs-missing">${esc(message)}</small>`:''}${dots}
        ${today===null?'':`<span class="phs-day-tag" style="left:${today/30*100}%">Day ${days}</span>`}</div></div>`;
    }).join('');
    const logs = [...(lead.crmMoveHistory || []),...(config.assignmentHistory?.(lead.dbId)||[])]
      .sort((a,b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
    const handoff = entry.section === 'dpa' ? `<div class="phs-field phs-handoff-events">
      <span>Handoff milestones · ${esc(stageTitle(entry.handoffProgress.stage))}</span><small>${engagement(engagementCounts(entry))}</small>
      <ol>${handoffStages.map(({title},index) => {
        const at = entry.handoffProgress.events[index];
        const record = config.canRecord && !at;
        const actions = ['', 'manager_live_call_held', '', 'manager_lender_approval_recorded'];
        const button = index === 2 ? 'data-agent-action="18"' : `data-handoff-event="${actions[index]}"`;
        return `<li><strong>${title}</strong><span>${at ? esc(createdLabel(at)) : 'Pending'}</span>
          ${record && index ? `<button type="button" ${button} data-lead="${esc(lead.id)}" aria-label="Record ${title}">Record</button>` : ''}</li>`;
      }).join('')}</ol></div>` : '';
    const contacts = phone
      ? `<a class="phs-call" href="tel:+${phone}">Call</a><a class="phs-text" href="sms:+${phone}">Text</a>`
      : '<span class="phs-no-phone">Phone unavailable</span>';
    return `<article class="phs-dashboard" aria-label="${title} lead dashboard"><h3 id="${config.headingId}">${title} <span>Lead dashboard</span></h3>
      <div class="phs-dashboard-grid"><div><div class="phs-fields">${fields.map(([name,value])=>field(name,value)).join('')}</div>
      ${handoff || `<div class="phs-actions"><strong>Engagement <small>${engagement(engagementCounts(entry))}</small></strong>
        <ol>${actions.map((action,index)=>{
          const has = entry.checks.has(index+1);
          const record = config.canRecord && index >= 16 && !entry.evidence.actions[index+1];
          return `<li class="${has?'phs-completed':''}"><span aria-hidden="true">${has?'✓':''}</span><span class="phs-sr">${has?'Recorded:':'Pending:'}</span>${action}
            ${record?`<button type="button" data-agent-action="${index+1}" data-lead="${esc(lead.id)}" aria-label="Record ${action}">Record</button>`:''}</li>`;
        }).join('')}</ol></div>`}
      <div class="phs-field"><span>Next step</span><strong>${esc(entry.next || 'Review lead')}</strong></div>
      <div class="phs-contact">${contacts}<button type="button" data-record="${esc(lead.id)}">Open in PrepHub</button>
      ${entry.handoff==='Handoff done' && entry.buyer?`<button type="button" data-dpa="${esc(entry.buyer.id)}">DPA Department</button>`:''}</div>
      ${logs.length?`<details class="phs-history"><summary>Lead activity log</summary><ul>${logs.map(item=>
        `<li>${esc(item.subject || item.summary)} · ${esc(createdLabel(item.occurred_at))}</li>`).join('')}</ul></details>`:''}
      </div><div class="phs-timeline"><h4>Day 0–30 timeline</h4>
        ${tracks.length?`<div class="phs-timeline-scroll" tabindex="0" aria-label="Journey timeline"><div class="phs-timeline-track">
          <div class="phs-axis"><div>${axis}</div></div>${lanes}
          <div class="phs-legend"><span><i></i>Message sent</span><span><i></i>Coming up</span></div></div></div>`:(trackCount?'<p>Track assignments are unavailable for this lead.</p>':'<p>No preparation tracks remaining.</p>')}
        ${tracks.length>0 && tracks.length<trackCount?`<p>${trackCount-tracks.length} track assignments are unavailable.</p>`:''}
        ${!config.complete?'<p role="status">Some engagement and delivery evidence is unavailable.</p>':''}</div></div></article>`;
  }

  return {overview,row,dashboard};
}
