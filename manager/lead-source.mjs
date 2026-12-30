// Where a client came from: G is the Google campaign, IG is the Instagram campaign.
export function sourceOf(a) {
  a ||= {}; const from = String(a.referrer || '').toLowerCase(), utm = String(a.utm_source || '').toLowerCase();
  if (a.gclid || a.gbraid || a.wbraid || utm.includes('google') || /(^|\/\/|\.)google\./.test(from)) return 'G';
  return /^(ig|instagram)$/.test(utm) || from.includes('instagram') || /instagram/i.test(a.source || '') || a.manychat || a.fbclid ? 'IG' : '';
}
