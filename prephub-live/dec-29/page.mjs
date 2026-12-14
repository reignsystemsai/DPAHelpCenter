import '/prephub-live/event.mjs?v=1';

const hero = document.querySelector('.hero');
const headline = hero.querySelector('h1');
headline.textContent = 'Up to $35,000 in Florida or up to $12,500 in Georgia';

const tagline = document.createElement('p');
tagline.textContent = 'toward your down payment / closing costs';
tagline.style.cssText = 'font-size:clamp(1rem,2.3vw,1.25rem);font-weight:400;margin:0 0 1rem';
headline.after(tagline);

const intro = hero.querySelector('.intro');
intro.textContent = "Join the DPA Help Center team live. We'll walk you through exactly what you need to work on next in PREPHUB and answer any questions you have on the spot.";

const benefits = document.createElement('ul');
benefits.style.cssText = 'margin:0 0 1.25rem;padding-inline-start:1.3rem';
for (const benefit of [
  'Get your questions answered live',
  'Join a community of first-time homebuyers',
  'Stay accountable and keep your goal in sight',
  'Learn how much down payment help is available + program details',
]) {
  const item = document.createElement('li');
  item.textContent = benefit;
  benefits.append(item);
}
intro.after(benefits);

const portrait = hero.querySelector('.portrait img');
portrait.src = '/prephub-live/dec-29/doug.webp';
portrait.style.objectPosition = '50% 24%';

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
