const day = 86400000;
const hour = 3600000;
const at = value => value ? new Date(value).getTime() : null;
const tick = (base, days) => base === null ? null : base + days * day;

export const creditVideos = {
  'd-day-10-email': 'credit_journey_paths',
  'a-day-5-email': 'credit_journey_paid_plan',
  'c-day-2-email': 'credit_journey_reports',
  'c2-day-7-email': 'credit_journey_analysis',
};

export function planCreditJourney(lead, now, { forecast = false } = {}) {
  const out = [];
  const created = at(lead.created_at);
  const login = at(lead.login_at);
  // The last time they opened PREPHUB, finished something, answered us, or had a call with the credit team booked.
  // Follow-ups count from here, so people who are working, or waiting for their call, are left alone.
  const active = Math.max(at(lead.active_at) || 0, at(lead.call_at) || 0) || null;
  const quietFrom = base => base === null ? null : Math.max(base, active || 0);
  const event = name => (lead.events || []).filter(item => item.kind === name).at(-1);
  const when = name => at(event(name)?.occurred_at);
  const choice = event('path');
  const chosen = at(choice?.occurred_at || lead.paid_at);
  const reports = at(lead.reports_at);
  // Uploading their reports is choosing to do it themselves. Nobody has to press a button to say so.
  const path = choice?.data?.path || (lead.paid_at ? 'paid' : reports !== null ? 'free' : null);
  const analysis = at(lead.analysis_at);
  const disputes = at(lead.disputes_at);
  const relevant = (time, anchor) => time !== null && (anchor === null || time >= anchor);
  const add = (id, due, key = 'once', ttl = 7 * day) => {
    if (due !== null && (forecast || due <= now) && due + ttl > now) out.push({ id, due, key:String(key), expires:due+ttl });
  };
  const interval = (id, start, days) => {
    if (start === null || (!forecast && now < start)) return;
    const cycle = Math.max(0, Math.floor((now-start)/(days*day)));
    add(id, tick(start, cycle*days), 'cycle-'+cycle, days*day);
    if (forecast && now >= start) add(id, tick(start, (cycle+1)*days), 'cycle-'+(cycle+1), days*day);
  };
  const steps = (base, schedule) => {
    for (const [id, offset] of schedule) add(id, tick(base, offset), 'once', offset <= 2 ? 2*day : 5*day);
  };
  const reaction = (id, e) => { if (e) add(id, at(e.occurred_at), e.id || e.occurred_at, day); };
  if (lead.ready || lead.submitted_at || lead.archived || created === null) return out;

  // Until the first login, Getting started looks after them. Credit begins when they open PREPHUB.
  // The credit team is already working with them.
  if (lead.with_team) return out;
  // Logged in, and no reports yet, whether or not they said they would do it themselves.
  if (login !== null && (!path || path === 'free' && reports === null)) {
    steps(login,[['d-day-0-3h-text',3/24]]);
    steps(quietFrom(login),[['d-day-2-email',2],['d-day-5-text',5],['d-day-7-call',7],['d-day-10-email',10],
      ['d-day-14-email',14],['d-day-21-email',21],['d-day-30-email',30],['d-day-30-text',33]]);
    interval('d-later-monthly-email',tick(quietFrom(login),60),30);
  }
  if (path === 'paid') {
    add('a-day-2-email',chosen,'request-'+chosen,day);
    // Only while there is a credit partner to do the reaching out.
    if (lead.credit_partner) reaction('a-day-3-text',event('partner_contact'));
    reaction('a-day-5-email',event('plan_started'));
    const checkin = tick(chosen,10);
    add('a-day-10-email',checkin);
    const well = when('going_well');
    const stalled = when('not_started');
    if (relevant(well,chosen) && (stalled === null || well > stalled)) {
      interval('a-day-21-text',Math.max(well,tick(chosen,21)),14);
    } else {
      const from = quietFrom(chosen), said = relevant(stalled,chosen) && !(active > stalled);
      const quiet = said ? stalled : tick(from,14);
      add('a2-day-14-text',quiet);
      add('a2-day-30-call',Math.max(quiet,tick(from,30)));
      interval('a2-later-monthly-email',Math.max(quiet,tick(from,60)),30);
    }
  }
  if (path === 'outside') {
    if (choice?.data?.check_back) {
      reaction('b-day-2-text',choice);
      const checkBack = at(choice.data.check_back);
      add('b-later-monthly-email',tick(checkBack,-7),'date-'+checkBack,7*day);
      add('b-later-monthly-call',checkBack,'date-'+checkBack,5*day);
    }
    const delays=(lead.events||[]).filter(e=>e.kind==='outside_delay');
    if (delays.length >= 2) reaction('s-any-day-email-2',delays.at(-1));
  }
  if (path === 'free') {
    reaction('c-day-2-email',choice);
    if (reports !== null) {
      const from = quietFrom(reports), stalled = analysis === null && now >= tick(from,2);
      if (stalled) add('c2-day-3-email',tick(from,2),'report-'+reports,3*day);
      else add('c-day-3-email',reports,'report-'+reports,2*day);
      if (stalled) {
        steps(from,[['c2-day-5-text',2],['c2-day-7-email',4],['c2-day-10-call',7],
          ['c2-day-21-email',18],['c2-day-30-text',27]]);
        interval('c2-later-monthly-email',tick(from,57),30);
      }
    }
    if (analysis !== null) {
      const combined = reports !== null && analysis >= reports && analysis-reports < day && disputes === null;
      add(combined?'c-day-5-text':'c-day-5-email',analysis,'review-'+analysis,day);
      // They know what to fix and stopped there.
      if (disputes === null) {
        const from = quietFrom(analysis);
        steps(from,[['c2-fix-email',3],['c2-fix-text',10],['c2-day-21-email',21],['c2-day-30-text',30]]);
        interval('c2-later-monthly-email',tick(from,60),30);
      }
    }
    if (disputes !== null) {
      add('c-day-7-email',disputes,'dispute-'+disputes,day);
      interval('c-day-45-text',tick(disputes,30),30);
    }
  }
  const reactions = {
    analysis_question:'q-any-day-text', needs_person:'q-any-day-email',
    challenge_choice:'s-any-day-email-4', stopped:'o-any-day-text',
    missed_call:'o-any-day-text-2', returned:'r-any-day-email'
  };
  for (const [eventType, id] of Object.entries(reactions)) reaction(id,event(eventType));
  if (choice?.data?.previous === 'free' && path === 'paid') reaction('s-any-day-email',choice);
  if (choice?.data?.previous === 'paid' && path === 'free') reaction('s-any-day-email-3',choice);
  // After STOP the normal provider acknowledgment still applies. The credit
  // check-in can move to email, while other scheduled texts stay suppressed.
  if (lead.sms_stopped && path === 'paid') {
    for (const job of out) if (job.id === 'a-day-21-text') job.id='o-any-day-email';
  }
  return out.sort((a,b)=>a.due-b.due || a.id.localeCompare(b.id));
}
