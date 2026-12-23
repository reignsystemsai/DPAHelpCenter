import { actions, arrivedLabel, createdLabel, handoffDone, handoffSteps, meter, percent } from './prephub-sections-model.mjs?v=6';
import { contactNumber, phoneActions } from './prephub-agent-ui.mjs?v=3';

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
    return {day,date:date.getUTCDate(),label:calLabel.format(date),iso:date.toISOString().slice(0,10),
      month: day===0 || date.getUTCDate()===1 ? calMonth.format(date) : ''};
  });
}


const touchIcon = {
  call:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  text:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
  email:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>'
};
const legend = `<span class="phs-key phs-ch-call"><i></i>Call</span><span class="phs-key phs-ch-text"><i></i>Text</span>
  <span class="phs-key phs-ch-email"><i></i>Email</span><span class="phs-key-sep"></span>
  <span class="phs-st-x"><i>×</i>Missed — tap for why</span><span class="phs-lg-today"><i></i>Today</span>
  <span class="phs-lg-spark"><i></i>Lead engaged</span><span class="phs-legend-live"><i></i>PrepHub Live</span>`;
// The standard first-30-days track: every lead hops on it the day they come in.
export const trackPlan = [
  [0,'call','Daisy call (within 5 min)'],[0,'text','Welcome text'],[1,'email','Welcome email + PrepHub login'],
  [3,'text','Follow-up text'],[5,'call','Daisy call'],[8,'email','Track lesson email'],[11,'text','Check-in text'],
  [18,'call','Daisy call'],[22,'email','Progress email'],[26,'text','Nudge text'],[30,'email','30-day review email']
];
const channelOf = row => row.channel === 'sms' ? 'text' : row.channel;
const failedStatus = new Set(['failed','canceled','undelivered','bounced']);
// Each planned touch is matched to a real send (same channel, within a day); past touches without one are missed.
export function trackTouches(calendar, live, today, communications) {
  if (!calendar.length) return [];
  const start = Date.parse(`${calendar[0].iso}T00:00:00Z`);
  const sends = communications.filter(row => row.direction === 'outbound' && ['call','sms','email'].includes(row.channel))
    .map(row => ({row, channel:channelOf(row), day:Math.round((Date.parse(`${easternDate.format(new Date(row.occurred_at||row.created_at))}T00:00:00Z`)-start)/86400000)}))
    .filter(send => send.day >= 0 && send.day <= 31);
  const used = new Set();
  const planned = trackPlan.map(([day,channel,label]) => ({day,channel,label}));
  if (live) planned.push({day:live.day,channel:'email',label:'PrepHub Live link email',live:true},
    {day:live.day,channel:'text',label:'PrepHub Live morning text',live:true},{day:live.day,channel:'text',label:'PrepHub Live 1-hour text',live:true});
  planned.sort((a,b) => a.day - b.day);
  const name = {call:'Call',text:'Text',email:'Email'};
  return planned.map(point => {
    const match = sends.find(send => !used.has(send) && send.channel === point.channel && Math.abs(send.day - point.day) <= 1);
    const date = calendar[point.day]?.label || '';
    let state, why = '';
    if (match) {
      used.add(match);
      const failed = failedStatus.has(match.row.status);
      state = failed ? 'missed' : 'sent';
      why = failed ? `${name[point.channel]} ${match.row.status}${match.row.metadata?.error ? ` · ${match.row.metadata.error}` : ''}` : `${match.row.status}`;
    } else state = today === null || point.day > today ? 'coming' : point.day === today ? 'coming' : 'missed';
    if (state === 'missed' && !why) why = 'No send record — needs review';
    const tip = `Day ${point.day} · ${date} · ${name[point.channel]} · ${point.label} · ${state==='sent'?`Sent (${why})`:state==='missed'?`Missed: ${why}`:'Coming up'}`;
    return {...point,state,tip};
  });
}
// Days the lead did something (opened, replied, logged in...), so the line lights up where they engaged.
export function engagementDays(entry, calendar) {
  if (!calendar.length) return [];
  const index = new Map(calendar.map(item => [item.iso, item.day]));
  const byDay = new Map();
  for (const [id, item] of Object.entries(entry.evidence?.actions || {})) {
    for (const date of item.days || []) {
      const day = index.get(date);
      if (day === undefined) continue;
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(actions[Number(id)-1]);
    }
  }
  return [...byDay].map(([day,labels]) => ({day,labels:labels.filter(Boolean)}));
}

// Engagement in the order it should happen: contact → PrepHub → learn → Doug → handoff.
export const engagementStages = [
  {title:'Make contact', actions:[1,2,3,4,5,6,7]},
  {title:'Get into PrepHub', actions:[9,10,11,12]},
  {title:'Learn', actions:[8,15]},
  {title:'Talk with Doug', actions:[13,14]},
  {title:'Handoff', actions:[16,17,18,19]}
];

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

  // Credit score the lead gave on the form. 0 = "Not sure".
  function creditText(value) {
    const n = Number(value) || 0;
    return n > 0 ? String(n) : 'Not sure';
  }
  function creditPill(value) {
    const n = Number(value) || 0;
    const tone = !n ? 'none' : n >= 640 ? 'good' : n >= 580 ? 'mid' : 'low';
    return `<span class="phs-credit phs-credit-${tone}">${esc(creditText(n))}</span>`;
  }

  function row(entry, phone, owner, selected, sections, readonly) {
    const {lead,days,tracks,trackCount} = entry;
    const id = esc(lead.id);
    return `<tr class="phs-lead-row" data-ph-row="${id}"><td><input type="checkbox" data-select="${id}" aria-label="Select ${esc(lead.name)}" ${selected?'checked':''}></td>
      <td data-column="Name"><button type="button" class="op phs-name" data-dashboard="${id}" aria-expanded="false"><span aria-hidden="true">›</span> ${esc(lead.name)}</button></td>
      <td data-column="Credit">${creditPill(lead.creditScore)}</td>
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
      <tr class="phs-dashboard-row" data-dashboard-for="${id}" hidden><td colspan="10"></td></tr>`;
  }

  function dashboard(entry, templates, now, config) {
    const {lead,days,tracks,trackCount} = entry;
    const phone = contactNumber(lead.phone);
    const today = days === null ? null : days;
    const title = esc(lead.name);
    const fields = [
      ['Came in',arrivedLabel(lead.intakeCreatedAt)],['Days in system',days===null?'Unknown':`${days} of 30 days`],
      ['Credit score',creditText(lead.creditScore)],['Readiness',`${percent(entry.score)} · ${trackCount} ${trackCount===1?'track':'tracks'}`],['Status',status(entry)]
    ];
    const pos = day => `${day/30*100}%`;
    const calendar = calendarDays(lead.intakeCreatedAt);
    const live = liveDay(lead.intakeCreatedAt);
    // In the live event right now: today is the Live day and the lead has joined it today.
    const liveNow = Boolean(live && today === live.day && calendar[today] &&
      (entry.evidence?.actions?.[15]?.days || []).includes(calendar[today].iso));
    const axis = calendar.map(({day,date,month})=>`<span class="phs-cal${day%7===0||day===30?' phs-cal-major':''}${day===today?' phs-cal-today':''}" style="left:${pos(day)}" title="Day ${day}${day===today?' · Today':''}"${month?` data-m="${esc(month)}"`:''}><b>${date}</b></span>`).join('') +
      (live ? `<span class="phs-live-label${liveNow?' phs-live-on':''}" style="left:${pos(live.day)}">PrepHub Live · ${esc(live.label)}</span>` : '');
    const ticks = calendar.map(({day})=>`<i class="phs-tick${day%7===0||day===30?' phs-tick-major':''}" style="left:${pos(day)}"></i>`).join('') +
      (live ? `<i class="phs-live-line${liveNow?' phs-live-on':''}" style="left:${pos(live.day)}"></i>` : '');
    const plan = trackTouches(calendar, live, today, config.communications || []);
    const stack = {};
    const points = plan.map(point => {
      const n = stack[point.day] = (stack[point.day] || 0) + 1;
      const level = n === 1 ? '' : n % 2 ? ` phs-pt-${Math.floor(n/2)}-up` : ` phs-pt-${n/2}-down`;
      return `<span tabindex="0" class="phs-pt phs-ch-${point.channel} phs-${point.state}${point.live?' phs-pt-live':''}${level}" style="left:${pos(point.day)}" aria-label="${esc(point.tip)}"><span class="phs-tooltip" aria-hidden="true">${esc(point.tip)}</span></span>`;
    }).join('');
    const sparks = engagementDays(entry, calendar).map(({day,labels}) =>
      `<span tabindex="0" class="phs-spark" style="left:${pos(day)}" aria-label="${esc(`Engaged · Day ${day} · ${labels.join(' · ')}`)}"><span class="phs-tooltip" aria-hidden="true">${esc(`Engaged · Day ${day} · ${labels.join(' · ')}`)}</span></span>`).join('');
    const lanes = `<div class="phs-lane phs-track-lane"><div class="phs-track-bubbles">${tracks.map(track=>bubble(track,true)).join('')}</div>
      <div class="phs-rail">${ticks}${sparks}${points}</div></div>`;
    const logs = [...(lead.crmMoveHistory || []),...(config.assignmentHistory?.(lead.dbId)||[])];
    const contacts = phone
      ? phoneActions(lead.phone,esc)
      : '<span class="phs-no-phone">Phone unavailable</span>';
    const stages = engagementStages.map(stage => ({...stage, done:stage.actions.filter(id=>entry.checks.has(id)).length}));
    const nextStage = stages.find(stage => stage.done === 0);
    const engagementList = `<strong>Engagement <small>${percent(meter(entry.checks.size,actions.length))}</small></strong>
        <div class="phs-eng-next"><span>Next step</span><b>${esc(entry.next || 'Review lead')}</b></div>
        ${stages.map((stage,n)=>`<section class="phs-eng-stage${stage===nextStage?' phs-eng-stage-next':''}${stage.done?' phs-eng-stage-active':''}">
          <h5><em>${n+1}</em>${esc(stage.title)}<small>${stage.done} of ${stage.actions.length}</small>${stage===nextStage?'<span>Next</span>':''}</h5>
          <ol>${stage.actions.map(id=>{
            const index = id-1, action = actions[index];
            const has = entry.checks.has(id);
            const record = config.canRecord && index >= 16 && !entry.evidence.actions[id];
            return `<li class="${has?'phs-completed':''}"><span aria-hidden="true">${has?'✓':''}</span><span class="phs-sr">${has?'Recorded:':'Pending:'}</span>${action}
              ${record?`<button type="button" data-agent-action="${id}" data-lead="${esc(lead.id)}" aria-label="Record ${action}">Record</button>`:''}</li>`;
          }).join('')}</ol></section>`).join('')}`;
    return `<article class="phs-dashboard phs-card" aria-label="${title} lead dashboard"><h3 id="${config.headingId}">${title} <span>Lead dashboard</span></h3>
      <div class="phs-timeline"><h4>Day 0–30 · ${esc(calendar[0]?.label||'')} – ${esc(calendar[30]?.label||'')}</h4>
        ${calendar.length?`<div class="phs-axis"><div>${axis}</div></div>${lanes}
          <div class="phs-legend">${legend}</div>`:'<p>Came-in date is unavailable for this lead.</p>'}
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
