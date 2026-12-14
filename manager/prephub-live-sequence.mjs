export const zone = 'America/New_York';
export const footer = 'DPA Help Center · 30 N Gould St, Ste R, Sheridan, WY 82801 · NMLS #1577487 · Equal Housing Opportunity';
export const smsFooter = 'Reply STOP to opt out.';
export const pieces = {
  invite28: ['email','Save your seat for PREPHUB Live','PREPHUB Live takes place {{date}} at 7 PM ET. Bring your first-time homebuyer preparation questions.\n\nSave my seat: {{register}}'],
  invite21: ['email','Three weeks until PREPHUB Live','Join PREPHUB Live {{date}} at 7 PM ET for help planning your next steps toward buying a home.\n\nSave my seat: {{register}}'],
  invite14: ['email','Two weeks until PREPHUB Live','PREPHUB Live is {{date}} at 7 PM ET. We’ll walk through homebuyer preparation and answer questions live.\n\nSave my seat: {{register}}'],
  invite7: ['email','PREPHUB Live is one week away','Join PREPHUB Live {{date}} at 7 PM ET. Bring a question about your next PREPHUB step.\n\nSave my seat: {{register}}'],
  tomorrowEmail: ['email','Tomorrow, 7 PM ET | PREPHUB Live','PREPHUB Live starts tomorrow at 7 PM ET.\n\nJoin the PREPHUB Live Room: {{join}}'],
  tomorrowSms: ['sms','','DPA Help Center: PREPHUB Live is tomorrow, 7 PM ET. Join: {{join}}'],
  todayEmail: ['email','Tonight at 7 PM ET | PREPHUB Live','PREPHUB Live starts tonight at 7 PM ET.\n\nJoin the PREPHUB Live Room: {{join}}'],
  hourSms: ['sms','','DPA Help Center: PREPHUB Live starts at 7 PM ET. Join the room: {{join}}'],
  quarterSms: ['sms','','DPA Help Center: PREPHUB Live starts in 15 minutes. Join the room: {{join}}'],
  replay: ['email','Watch the PREPHUB Live replay','The PREPHUB Live replay is available. Watch when you have time, then open PREPHUB for your next preparation step.\n\nWatch the replay: {{replay}}\nOpen PREPHUB: {{prephub}}'],
  thanks: ['email','Thanks for joining PREPHUB Live','Thanks for joining PREPHUB Live. Your next preparation step is waiting in PREPHUB.\n\nOpen PREPHUB: {{prephub}}'],
};
export const windows = [
  ['invite28',-28,'10:00'],['invite21',-21,'10:00'],['invite14',-14,'10:00'],['invite7',-7,'10:00'],
  ['tomorrowEmail',-1,'10:00'],['tomorrowSms',-1,'10:00'],['todayEmail',0,'09:00'],
  ['hourSms',0,'18:00'],['quarterSms',0,'18:45'],['replay',1,'10:00'],['thanks',1,'10:00'],
];
export function render(key, edit, links) {
  const [channel, subject, body] = pieces[key];
  const fill = value => value.replace(/\{\{([a-z]+)\}\}/g, (_, name) => links[name] ?? '');
  return {channel, subject:fill(edit?.subject ?? subject), text:fill(edit?.body ?? body) +
    (channel === 'sms' ? '\n' + smsFooter : '\n\n' + footer + '\nUnsubscribe: ' + links.unsubscribe)};
}
