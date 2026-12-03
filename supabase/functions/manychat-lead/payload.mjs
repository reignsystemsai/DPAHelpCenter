const identifier = /^[a-z\d][a-z\d_.:-]{0,79}$/i;
const name = /^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{0,79}$/u;
const emailPattern = /^[a-z\d!#$%&'*+\/=?^_`{|}~.-]+@(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i;
const value = (body, key) => typeof body[key] === 'string' ? body[key].trim() : '';

export function normalizeManyChat(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('Send a JSON object.');
  const first_name = value(body, 'first_name'), last_name = value(body, 'last_name');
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

  const state = value(body, 'state').toUpperCase();
  if (!['FL', 'GA'].includes(state)) throw Error('state must be FL or GA.');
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
    const time=Date.parse(selectedAt);
    if(version!=="2026-12-03-ig-sms"||!Number.isFinite(time)||time>Date.now()+300000||time<Date.now()-86400000)
      throw Error("Send the actual affirmative SMS tap timestamp and current disclosure version.");
    sms_consent={version,selectedAt:new Date(time).toISOString()};
  }
  return {sms_consent,ig_user_id, ig_username, first_name, last_name, email, phone:'+1'+national, state, source, interest, manychat_contact_id, is_test};
}
