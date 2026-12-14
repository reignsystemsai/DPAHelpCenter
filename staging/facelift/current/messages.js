const currentLink = 'https://www.dpahelpcenter.com/booking/#' + 'a'.repeat(48);
const time = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'full', timeStyle: 'short', timeZone: 'America/New_York',
}).format(new Date('2026-12-16T19:30:00Z')) + ' ET';
document.querySelector('[data-invite]').textContent = 'Congratulations on completing your application! Next step: meet with Doug.\n\nBook your live call: ' + currentLink;
const confirmation = `DPA Help Center: Your phone call with Doug is confirmed for ${time}. ${currentLink}`;
document.querySelector('[data-email]').textContent = confirmation;
document.querySelector('[data-sms]').textContent = confirmation + ' Reply STOP to opt out.';
