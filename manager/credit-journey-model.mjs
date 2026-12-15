export const days = ['Day 0', 'Day 0 +3h', 'Day 2', 'Day 3', 'Day 5', 'Day 7', 'Day 10',
  'Day 14', 'Day 21', 'Day 30', 'Day 45', 'Day 60', 'Later/Monthly', '100%'];
export const rows = {
  All: 'Welcome', N: 'Never logged in', D: 'Logged in · hasn’t picked a path',
  A: 'Picked a plan', A2: 'Picked a plan · went quiet', B: 'Has their own plan',
  C: 'Doing it free · moving fast', C2: 'Doing it free · stopped on a step',
  Q: 'Asks a question', S: 'Switches paths', O: 'Opt-outs & no pickup',
  R: 'Comes back', Handoff: '100% handoff',
};
export const channels = { email: 'Emails', text: 'Texts', call: 'Calls' };

export function dayColumn(day) {
  return day === 'Any day' ? day : days.find(date => date === day || day.startsWith(date + '-'));
}

export function orderMessages(messages) {
  return [...messages].sort((a, b) => {
    const rank = message => message.row_code === 'Handoff' ? days.length + 1
      : message.day_label === 'Any day' ? days.length : days.indexOf(dayColumn(message.day_label));
    return rank(a) - rank(b) || Object.keys(rows).indexOf(a.row_code) - Object.keys(rows).indexOf(b.row_code) ||
      a.position - b.position;
  });
}

export function weeklyNudges(messages) {
  const calendar = {};
  for (const { day_label: day, counted } of messages) {
    if (!counted) continue;
    const number = day.match(/^Day (\d+)/)?.[1];
    const week = number === undefined ? day : 'Week ' + (Math.floor(Number(number) / 7) + 1);
    calendar[week] = (calendar[week] || 0) + 1;
  }
  return calendar;
}

export function daisyFilter(prompt) {
  const question = prompt.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  const target = question.match(/^(?:please )?(?:show(?: me)? )?(?:the )?(.+?)(?: please)?$/)?.[1];
  const channel = { email: 'email', emails: 'email', text: 'text', texts: 'text', sms: 'text',
    call: 'call', calls: 'call', everything: 'all', all: 'all' }[target];
  if (channel === 'all' || Object.hasOwn(channels, channel)) return { channel };
  const row = target?.match(/^row ([a-z][2]?)$/)?.[1]?.toUpperCase();
  if (row && Object.hasOwn(rows, row)) return { channel: 'all', row };
  const day = target?.match(/^day (\d+)(?:\s*(?:\+|plus)\s*3\s*(?:h|hrs?|hours?))?$/);
  if (day) {
    const label = 'Day ' + day[1] + (day[0] === 'day ' + day[1] ? '' : ' +3h');
    if (days.includes(label)) return { channel: 'all', day: label };
  }
  return null;
}

const stateOffers = {
  FL: 'Up to $35,000 toward your down payment / closing costs\nFlorida Hometown Heroes · for those who qualify',
  GA: 'Up to $12,500 toward your down payment / closing costs\nGeorgia Dream PEN/CHOICE · for those who qualify',
};
export const sampleFields = { first_name: 'Avery', readiness_score: 75,
  chosen_plan: 'Credit Pathway', check_back_date: 'March 16', plan_url: 'https://www.dpahelpcenter.com/prephub/',
  credit_url: 'https://www.dpahelpcenter.com/prephub/?view=credit',
  application_url: 'https://www.dpahelpcenter.com/application/', booking_url: 'https://www.dpahelpcenter.com/booking/' };

export function mergeCreditCopy(text, fields, state, channel) {
  const offer = Object.hasOwn(stateOffers, state) ? stateOffers[state] : 'Down payment assistance starts here';
  const stateAmount = channel === 'call' ? offer.replace(' / closing costs', ' or closing costs') : offer;
  const values = { ...fields, state_amount: stateAmount };
  return text.replace(/\{\{([a-z_]+)\}\}/g, (token, name) => Object.hasOwn(values, name) ? values[name] : token);
}
