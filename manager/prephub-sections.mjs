import { actions, createdLabel, creditMarkers, handoffDone, handoffSteps, meter, percent } from './prephub-sections-model.mjs?v=4';
import { contactNumber } from './prephub-agent-ui.mjs?v=2';

const letters = {credit:'C',income:'I',employment:'J',taxes:'T'};
const bar = (value,label) => `<div class="phs-bar" role="progressbar" aria-label="${label}" aria-valuenow="${Math.round(value)}"><i style="width:${value}%"></i></div>`;
const status = entry => entry.stalled ? `Stalled ${entry.stalled}d` : 'Moving';
const badge = entry => `<span class="phs-badge${entry.stalled?' phs-stalled':''}">${status(entry)}</span>`;
const engagement = entry => `${percent(meter(entry.checks.size,actions.length))} · ${entry.checks.size} of ${actions.length} actions`;

const easternDate = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const liveLabelFormat = new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'});
// PrepHub Live is always the last Tuesday of the month: the special day on every lead's timeline.
export function liveDay(created) {
  const at = new Date(created);
  if (!created || !Number.isFinite(+at)) return null;
  const [y,m,d] = easternDate.format(at).split('-').map(Number);
  const start = Date.UTC(y,m-1,d);
  for (let month = m-1; month <= m+1; month++) {
    const last = new Date(Date.UTC(y,month+1,0));
    last.setUTCDate(last.getUTCDate()-(last.getUTCDay()+5)%7);
    const day = Math.round((last - start)/86400000);
    if (day >= 0) return day <= 30 ? {day, label:liveLabelFormat.format(last)} : null;
  }
  return null;
}

// The 31 calendar days of a lead's 30-day window, starting the Eastern day they came in.
const calMonth = new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short'});
const calLabel = new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
export function calendarDays(created) {
  const at = new Date(created);
  if (!created || !Number.isFinite(+at)) return [];
  const [y,m,d] = easternDate.format(at).split('-').map(Number);
  return Array.from({length:31},(_,day)=>{
    const date = new Date(Date.UTC(y,m-1,d+day));
    return {day,date:date.getUTCDate(),label:calLabel.format(date),
      month: day===0 || date.getUTCDate()===1 ? calMonth.format(date) : ''};
  });
}

export function sectionViews(esc, crm) {
  const bubble = (track, on) => `<span tabindex="0" class="phs-bubble${on?'':' phs-off'}" aria-label="${esc(track.label)}${on?'':' (inactive)'}"><span aria-hidden="true">${letters[track.key]}</span><span class="phs-tooltip" aria-hidden="true">${esc(track.label)}</span></span>`;
  const field = (name,value) => `<div class="phs-field"><span>${name}</span><strong>${esc(value)}</strong></div>`;

  const stepBubble = (step, on) => `<span tabindex="0" class="phs-bubble${on?'':' phs-off'}" aria-label="${esc(step.label)}${on?' (done)':' (to do)'}"><span aria-hidden="true">${step.letter}</span><span class="phs-tooltip" aria-hidden="true">${esc(step.label)}</span></span>`;

  function handoffOverview(list) {
    const done = list.reduce((total,entry) => total+handoffSteps.filter(step=>handoffDone(entry,step)).length,0);
    const possible = list.length * handoffSteps.length;
    const value = meter(done,possible);
    const cards = handoffSteps.map(step => {
      const count = list.filter(entry => handoffDone(entry,step)).length;
      return `<div class="phs-ring-card"><div class="phs-ring" style="--fraction:${meter(count,list.length)}%"><strong>${count}</strong></div>
        <div><strong>${esc(step.label)}</strong><small>${count} done · ${list.length-count} to go</small></div></div>`;
    }).join('');
    return `<div class="phs-meter"><div><strong>Handoff meter</strong><small>Handoff steps recorded for these leads</small></div>
      ${bar(value,'Handoff progress')}<div class="phs-meter-total"><b>${percent(value)}</b><small>${done} of ${possible} steps</small></div></div>
      <div class="phs-rings">${cards}</div>`;
  }

  function overview(list, key) {
    if (key === 'dpa') return handoffOverview(list);
    const completed = list.reduce((total,entry) => total+entry.checks.size,0);
    const possible = list.length * actions.length;
    const value = meter(completed,possible);
    const subgroups = [
      ['Logged in',entry => entry.logged],
      ['Working in PrepHub',(entry,track) => entry.evidence.tracks?.[track]?.working],
      ['Responded to track',(entry,track) => entry.evidence.tracks?.[track]?.responded]
    ];
    const cards = crm.tracks.map(track => {
      const tracked = list.filter(entry => entry.tracks.includes(track));
      const moving = tracked.filter(entry => !entry.stalled).length;
      const fraction = meter(moving,tracked.length);
      const counts = key !== 'preparation' ? '' : `<ul>${subgroups.map(([name,test]) =>
        `<li><span>${name}</span><b>${tracked.filter(entry=>test(entry,track.key)).length}</b></li>`).join('')}</ul>`;
      return `<div class="phs-ring-card"><div class="phs-ring" style="--fraction:${fraction}%"><strong>${tracked.length}</strong></div>
        <div><strong>${esc(track.label)}</strong><small>${moving} moving · ${tracked.length-moving} stalled</small></div>${counts}</div>`;
    }).join('');
    return `<div class="phs-meter"><div><strong>Engagement meter</strong><small>Engagement actions recorded in this range</small></div>
      ${bar(value,'Section engagement')}<div class="phs-meter-total"><b>${percent(value)}</b><small>${completed} of ${possible} actions</small></div></div>
      <div class="phs-rings">${cards}</div>`;
  }

  function row(entry, phone, owner, selected, sections, readonly) {
    const {lead,days,tracks,trackCount} = entry;
    const id = esc(lead.id);
    return `<tr class="phs-lead-row" data-ph-row="${id}"><td><input type="checkbox" data-select="${id}" aria-label="Select ${esc(lead.name)}" ${selected?'checked':''}></td>
      <td data-column="Name"><button type="button" class="op phs-name" data-dashboard="${id}" aria-expanded="false"><span aria-hidden="true">›</span> ${esc(lead.name)}</button></td>
      <td data-column="Phone">${phone}</td><td data-column="Engagement">${bar(meter(entry.checks.size,actions.length),'Personal engagement')}<small>${engagement(entry)}</small></td>
      ${entry.section==='dpa'
        ? `<td data-column="Handoff"><div class="phs-track-list">${handoffSteps.map(step=>stepBubble(step,handoffDone(entry,step))).join('')}</div></td>`
        : `<td data-column="Tracks"><div class="phs-track-list">${crm.tracks.map(track=>bubble(track,tracks.includes(track))).join('')}</div>${tracks.length<trackCount?`<small>${trackCount-tracks.length} unidentified</small>`:''}</td>`}
      <td data-column="Days in system">${days===null?'Unknown':`<b>Day ${days}</b>`}
        ${days===null?'':bar(meter(Math.min(days,30),30),'Days in system')}</td>
      <td data-column="Status">${badge(entry)}</td><td data-column="Move"><details class="phs-move"><summary>↓ Move</summary>
        <div>${sections.filter(section=>section.key!==entry.section).map(section=>
          `<button type="button" data-move-destination="${section.key}" data-lead="${id}" ${readonly?'disabled':''}>Move to ${esc(section.title)}</button>`).join('')}
          ${readonly?'<small>Read-only preview</small>':''}</div></details></td><td data-column="Owner">${owner}</td></tr>
      <tr class="phs-dashboard-row" data-dashboard-for="${id}" hidden><td colspan="9"></td></tr>`;
  }

  function dashboard(entry, templates, now, config) {
    const {lead,days,tracks,trackCount} = entry;
    const phone = contactNumber(lead.phone);
    const today = days === null ? null : days;
    const markers = tracks.some(track=>track.key==='credit') ? creditMarkers(entry,templates,now) : [];
    const title = esc(lead.name);
    const fields = [
      ['Came in',createdLabel(lead.intakeCreatedAt)],['Days in system',days===null?'Unknown':`${days} of 30 days`],
      ['Readiness',`${percent(entry.score)} · ${trackCount} ${trackCount===1?'track':'tracks'}`],['Status',status(entry)]
    ];
    const pos = day => `${day/30*100}%`;
    const calendar = calendarDays(lead.intakeCreatedAt);
    const live = liveDay(lead.intakeCreatedAt);
    const axis = calendar.map(({day,date,month})=>`<span class="phs-cal${day%7===0||day===30?' phs-cal-major':''}" style="left:${pos(day)}">
        <em>${day}</em><b>${date}</b>${month?`<u>${esc(month)}</u>`:''}</span>`).join('') +
      (live ? `<span class="phs-live-label${today!==null && Math.abs(today-live.day)<6?' phs-live-low':''}" style="left:${pos(live.day)}">PrepHub Live · ${esc(live.label)}</span>` : '') +
      (today!==null && today<=30 && calendar[today] ? `<span class="phs-today-label" style="left:${pos(today)}">Today · ${esc(calendar[today].label)}</span>` : '');
    const ticks = calendar.map(({day})=>`<i class="phs-tick${day%7===0||day===30?' phs-tick-major':''}" style="left:${pos(day)}"></i>`).join('') +
      (live ? `<i class="phs-live-line" style="left:${pos(live.day)}"></i>` : '') +
      (today!==null && today<=30 ? `<i class="phs-today-line" style="left:${pos(today)}"></i><i class="phs-today-dot" style="left:${pos(today)}" title="Today · Day ${today}"></i>` : '');
    const lanes = tracks.map(track=>{
      const credit = track.key==='credit';
      const message = credit ? (templates.length?'':'Credit · Marketing journey unavailable') : track.label+' · journey not built yet';
      const dots = credit ? markers.map(point=>{
        const state = point.sent ? 'Sent' : 'Coming up';
        const label = `${state} · Day ${point.day} · ${[...point.labels].join(' · ')}`;
        const sharesDay = point.sent === false && markers.some(other=>other.day===point.day && other.sent);
        return `<span tabindex="0" class="phs-dot${point.sent?' phs-sent':''}${sharesDay?' phs-dot-high':''}" style="left:${pos(point.day)}"
          aria-label="${esc(label)}"><span class="phs-tooltip" aria-hidden="true">${esc(label)}</span></span>`;
      }).join('') : '';
      return `<div class="phs-lane">${bubble(track,true)}<div class="phs-rail">${ticks}
        ${message?`<small class="phs-missing">${esc(message)}</small>`:''}${dots}</div></div>`;
    }).join('');
    const logs = [...(lead.crmMoveHistory || []),...(config.assignmentHistory?.(lead.dbId)||[])];
    const contacts = phone
      ? `<a class="phs-call" href="tel:+${phone}">Call</a><a class="phs-text" href="sms:+${phone}">Text</a>`
      : '<span class="phs-no-phone">Phone unavailable</span>';
    const engagementList = `<strong>Engagement <small>${engagement(entry)}</small></strong>
        <ol>${actions.map((action,index)=>{
          const has = entry.checks.has(index+1);
          const record = config.canRecord && index >= 16 && !entry.evidence.actions[index+1];
          return `<li class="${has?'phs-completed':''}"><span aria-hidden="true">${has?'✓':''}</span><span class="phs-sr">${has?'Recorded:':'Pending:'}</span>${action}
            ${record?`<button type="button" data-agent-action="${index+1}" data-lead="${esc(lead.id)}" aria-label="Record ${action}">Record</button>`:''}</li>`;
        }).join('')}</ol>`;
    return `<article class="phs-dashboard phs-card" aria-label="${title} lead dashboard"><h3 id="${config.headingId}">${title} <span>Lead dashboard</span></h3>
      <div class="phs-timeline"><h4>Day 0–30 · ${esc(calendar[0]?.label||'')} – ${esc(calendar[30]?.label||'')}</h4>
        ${tracks.length?`<div class="phs-axis"><div>${axis}</div></div>${lanes}
          <div class="phs-legend"><span><i></i>Message sent</span><span><i></i>Coming up</span><span class="phs-legend-today"><i></i>Today</span><span class="phs-legend-live"><i></i>PrepHub Live</span></div>`:(trackCount?'<p>Track assignments are unavailable for this lead.</p>':'<p>No preparation tracks remaining.</p>')}
        ${tracks.length>0 && tracks.length<trackCount?`<p>${trackCount-tracks.length} track assignments are unavailable.</p>`:''}
        ${!config.complete?'<p role="status">Some engagement and delivery evidence is unavailable.</p>':''}</div>
      <div class="phs-lower"><div class="phs-left"><div class="phs-fields">${fields.map(([name,value])=>field(name,value)).join('')}</div>
        <div class="phs-contact">${contacts}<button type="button" data-record="${esc(lead.id)}">Open in PrepHub</button>
        ${entry.handoff==='Handoff done' && entry.buyer?`<button type="button" data-dpa="${esc(entry.buyer.id)}">DPA Department</button>`:''}</div></div>
      <div class="phs-right"><button type="button" class="phs-eng-open" data-engagement aria-haspopup="dialog" aria-label="Engagement ${percent(meter(entry.checks.size,actions.length))}, open details"><span class="phs-eng-name">Engagement</span><span class="phs-eng-meter" role="progressbar" aria-valuenow="${Math.round(meter(entry.checks.size,actions.length))}" aria-valuemin="0" aria-valuemax="100"><i style="width:${meter(entry.checks.size,actions.length)}%"></i></span><b class="phs-eng-pct">${percent(meter(entry.checks.size,actions.length))}</b><span aria-hidden="true">›</span></button>
        <div class="phs-field phs-next"><span>Next step</span><strong>${esc(entry.next || 'Review lead')}</strong></div>
        ${logs.length?`<details class="phs-history"><summary>Lead activity log</summary><ul>${logs.map(item=>
          `<li>${esc(item.subject || item.summary)} · ${esc(createdLabel(item.occurred_at))}</li>`).join('')}</ul></details>`:''}</div></div>
      <template data-engagement-list>${engagementList}</template></article>`;
  }

  return {overview,row,dashboard};
}
