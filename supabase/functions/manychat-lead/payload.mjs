const identifier = /^[a-z\d][a-z\d_.:-]{0,79}$/i;
const name = /^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{0,79}$/u;
const emailPattern = /^[a-z\d!#$%&'*+\/=?^_`{|}~.-]+@(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i;
const value = (body, key) => typeof body[key] === 'string' ? body[key].trim() : '';

function parseConsentTime(timestamp) {
  const parts = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(timestamp);
  if (!parts) return NaN;
  const [, year, month, day] = parts.map(Number);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthLengths = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= monthLengths[month - 1] ? Date.parse(timestamp) : NaN;
}

export function normalizeManyChat(body, receivedAt = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('Send a JSON object.');
  let first_name = value(body, 'first_name'), last_name = value(body, 'last_name');
  if (!last_name) {
    const gap = first_name.search(/\s/);
    if (gap !== -1) {
      last_name = first_name.slice(gap).trim();
      first_name = first_name.slice(0,gap);
    }
  }
  if (!name.test(first_name) || !name.test(last_name)) throw Error('Enter a valid first_name and last_name.');
  const email = value(body, 'email').toLowerCase();
  if (email.length > 254 || !emailPattern.test(email) || email.includes('..') || /^[.]|\.@/.test(email))
    throw Error('Enter a valid email address.');

  const input = value(body, 'phone');
  if (input.length > 30 || !/^\+?[\d ().-]+$/.test(input)) throw Error('Enter a valid US phone number.');
  const digits = input.replace(/\D/g, '');
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if ((input.startsWith('+') && !/^1\d{10}$/.test(digits)) || !/^[2-9]\d{2}[2-9]\d{6}$/.test(national))
    throw Error('Enter a valid US phone number.');
  const is_test = email.endsWith('@example.test') && /^[2-9]\d{2}55501\d{2}$/.test(national);
  if (!is_test && (email.endsWith('.test') || /^[2-9]\d{2}55501\d{2}$/.test(national)))
    throw Error('Use a deliverable email and phone, or the documented test contact format.');

  const state_raw = typeof body.state === 'string' ? body.state : '';
  const stateInput = state_raw.trim().toLowerCase();
  let state = 'unknown';
  if (stateInput === 'fl' || stateInput === 'florida') state = 'FL';
  if (stateInput === 'ga' || stateInput === 'georgia') state = 'GA';
  const interest = value(body, 'interest').toLowerCase();
  if (!['apply', 'prephub', 'live'].includes(interest)) throw Error('interest must be apply, prephub, or live.');
  const ig_user_id = value(body, 'ig_user_id'), manychat_contact_id = value(body, 'manychat_contact_id');
  if (!identifier.test(ig_user_id) || !identifier.test(manychat_contact_id))
    throw Error('ig_user_id and manychat_contact_id are required as strings.');
  const ig_username = value(body, 'ig_username').replace(/^@/, '').toLowerCase();
  if (!/^[a-z\d_.]{1,30}$/.test(ig_username)) throw Error('Enter a valid ig_username.');
  const source = value(body, 'source').toLowerCase();
  if (!/^[a-z\d][a-z\d_-]{0,59}$/.test(source)) throw Error('Enter a source such as reel-01 or story-reply.');
  let sms_consent=null;
  if (body.prephub_sms_opt_in === true) {
    const version=value(body,"prephub_sms_disclosure"), selectedAt=value(body,"prephub_sms_selected_at");
    const parsedTime = parseConsentTime(selectedAt);
    const time = Number.isFinite(parsedTime) ? parsedTime : receivedAt;
    if(!["2026-12-03-ig-sms","2026-12-03-ig-call-sms"].includes(version)||time>receivedAt+300000||time<receivedAt-86400000)
      throw Error("Send the actual affirmative SMS tap timestamp and current disclosure version.");
    sms_consent={version,selectedAt:new Date(time).toISOString()};
  }
  return {sms_consent,ig_user_id, ig_username, first_name, last_name, email, phone:'+1'+national, state, state_raw, source, interest, manychat_contact_id, is_test};
}
