import { emailDesign, emailEditorBody } from './prephub-live-email.mjs';
export const zone = 'America/New_York';
export const footer = 'DPA Help Center · 30 N Gould St, Ste R, Sheridan, WY 82801 · NMLS #1577487 · Equal Housing Opportunity';
export const smsFooter = 'Reply STOP to opt out.';
export const pieces = {
  invite28: ['email',emailDesign.invite28.subject,emailEditorBody('invite28')],
  invite21: ['email',emailDesign.invite21.subject,emailEditorBody('invite21')],
  invite14: ['email',emailDesign.invite14.subject,emailEditorBody('invite14')],
  invite7: ['email',emailDesign.invite7.subject,emailEditorBody('invite7')],
  tomorrowEmail: ['email',emailDesign.tomorrowEmail.subject,emailEditorBody('tomorrowEmail')],
  tomorrowSms: ['sms','',"Hi {{first}}, it's DPA Help Center. PREPHUB Live is tomorrow at 7 PM ET. Here's your link: {{join}}"],
  todayEmail: ['email',emailDesign.todayEmail.subject,emailEditorBody('todayEmail')],
  hourSms: ['sms','',"{{first}}, PREPHUB Live starts in 1 hour - 7 PM ET. Tap to join from your phone: {{join}}"],
  quarterSms: ['sms','',"We go live in 15 minutes, {{first}}. Grab your question and tap to join: {{join}}"],
  replay: ['email',emailDesign.replay.subject,emailEditorBody('replay')],
  thanks: ['email',emailDesign.thanks.subject,emailEditorBody('thanks')],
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
    (channel === 'sms' ? ' ' + smsFooter : '\n\n' + footer + '\nUnsubscribe: ' + links.unsubscribe)};
}
