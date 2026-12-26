// The two texts that go out when somebody taps "Help me file my taxes". The sender and the Manager both read them from here.
const tel = p => { const d = String(p || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : ''; };
export const helpText = ({ first }) => 'DPA Help Center: Hi ' + (first || 'there') + ', we got your request for help with your taxes. One of our preferred affiliate tax professionals will reach out to you. Reply STOP to opt out.';
export const partnerText = ({ name, phone }) => 'DPA Help Center: New tax client for you.\n\n' + name + '\n' + tel(phone) + '\n\nThey asked for help filing their taxes and know you will be calling. Reply STOP to opt out.';
