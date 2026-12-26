import '/prephub-live/event.mjs?v=2';

const hero = document.querySelector('.hero');
const styles = document.createElement('link');
styles.rel = 'stylesheet';
styles.href = '/prephub-live/dec-29/page.css?v=3';
document.head.append(styles);

hero.classList.add('december-hero');
hero.querySelector('.kicker').remove();
const headline = hero.querySelector('h1');
headline.innerHTML = '<span class="offer-amount">Up to $35,000</span> <span class="offer-location">in Florida or up to</span> <span class="offer-location"><span class="offer-amount">$12,500</span> in Georgia</span>';

const tagline = document.createElement('p');
tagline.textContent = 'toward your down payment / closing costs';
tagline.className = 'offer-tagline';
headline.after(tagline);

const intro = hero.querySelector('.intro');
intro.textContent = "Join the DPA Help Center team live. We'll walk you through exactly what you need to work on next in PREPHUB and answer any questions you have on the spot.";

const benefits = document.createElement('ul');
benefits.className = 'event-benefits';
for (const [icon, benefit] of [
  ['?', 'Get your questions answered live'],
  ['⌂', 'Join a community of first-time homebuyers'],
  ['✓', 'Stay accountable and keep your goal in sight'],
  ['$', 'Learn how much down payment help is available + program details'],
]) {
  const item = document.createElement('li');
  const symbol = document.createElement('span');
  symbol.className = 'benefit-icon';
  symbol.setAttribute('aria-hidden', 'true');
  symbol.textContent = icon;
  item.append(symbol, benefit);
  benefits.append(item);
}
intro.before(benefits);

const portrait = hero.querySelector('.portrait img');
portrait.src = '/prephub-live/dec-29/doug-cutout.webp';
const caption = hero.querySelector('figcaption');
caption.classList.remove('glass');
caption.textContent = 'Host: Douglas R. Thompson';

const footer = document.createElement('div');
footer.className = 'hero-footer wrap';
footer.append(document.getElementById('countdown'));
const details = hero.nextElementSibling;
details.id = 'event-details';
const scrollLink = document.createElement('a');
scrollLink.className = 'event-scroll';
scrollLink.href = '#event-details';
scrollLink.innerHTML = '<span class="sr-only">Explore the event details</span>';
footer.append(scrollLink);
hero.append(footer);

const video = document.getElementById('event-video');
const placeholder = document.getElementById('video-placeholder');
video.playsInline = true;
const welcomeLink = document.createElement('a');
welcomeLink.href = '/webinar-2';
welcomeLink.textContent = 'Watch Welcome to PREPHUB';
placeholder.replaceChildren(welcomeLink);

const welcome = new URL('https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/webinar-public');
welcome.searchParams.set('id', '7cc7ff7d-cba0-4192-88cb-ce6870ad9152');

if (!video.getAttribute('src')) {
  try {
    const response = await fetch(welcome);
    const data = response.ok ? await response.json() : null;
    const source = data?.webinar?.video_url;
    // The shared event module takes precedence when a dedicated event video is configured.
    if (!video.getAttribute('src') && typeof source === 'string' && source.startsWith('https://')) {
      video.src = source;
      video.hidden = false;
      placeholder.hidden = true;
    }
  } catch {
    // The existing welcome webinar remains available from the visible link.
  }
}
