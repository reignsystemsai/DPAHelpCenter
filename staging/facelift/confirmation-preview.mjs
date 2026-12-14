const link = location.origin + '/booking/#video-confirmed';
const body = 'DPA Help Center: Your video call with Doug is confirmed for Tuesday, January 5, 2027 at 2:00 PM ET. ' + link;
document.querySelector('[data-email]').textContent = body;
document.querySelector('[data-text]').textContent = body + ' Reply STOP to opt out.';
