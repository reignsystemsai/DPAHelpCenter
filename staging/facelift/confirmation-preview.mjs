import { bookingConfirmation } from '/confirmation.mjs';
const fixture = bookingConfirmation({method:'phone',time:'Tuesday, January 5, 2027 at 2:00 PM ET',link:location.origin + '/booking/#confirmed'});
document.querySelector('iframe').srcdoc = fixture.html;
document.querySelector('pre').textContent = fixture.text + '\nReply STOP to opt out.';
