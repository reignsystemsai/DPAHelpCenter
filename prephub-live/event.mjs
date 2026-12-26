const root = '/prephub-live/';
if (!document.querySelector('#registration')) {
  const response = await fetch(root);
  if (!response.ok) throw Error('PREPHUB Live is unavailable.');
  const page = new DOMParser().parseFromString(await response.text(),'text/html');
  document.head.replaceChildren(...[...page.head.children].filter(element => element.tagName !== 'SCRIPT'));
  document.body.replaceChildren(...page.body.children);
}
const endpoint = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-live-sequence';
const zone = 'America/New_York';
const monthCodes = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const byId = id => document.getElementById(id);
const hash = new URLSearchParams(location.hash.slice(1));
const token = hash.get('invite') || '';
const test = hash.get('test') === '1';
const guestKey = 'prephub-live-guest';
const format = new Intl.DateTimeFormat('en-US',{timeZone:zone,weekday:'long',month:'short',day:'numeric'});
const short = new Intl.DateTimeFormat('en-US',{timeZone:zone,weekday:'short',month:'short',day:'numeric'});
const easternMonth = new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'numeric'});
const offset = new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'longOffset'});
function dateFor(year,month) {
  const date = new Date(Date.UTC(year,month+1,0,19));
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+5)%7);
  const name=offset.formatToParts(date).find(part=>part.type==='timeZoneName').value;
  const [,sign,hours,minutes]=name.match(/^GMT([+-])(\d{2}):(\d{2})$/);
  return {iso:date.toISOString().slice(0,10),slug:monthCodes[date.getUTCMonth()]+'-'+date.getUTCDate(),
    start:date.getTime()-(sign==='-'?-1:1)*(Number(hours)*60+Number(minutes))*60000};
}
function chooseDate() {
  const now = new Date();
  const local = Object.fromEntries(easternMonth.formatToParts(now).map(({type,value})=>[type,value]));
  const dates = Array.from({length:15},(_,i)=>dateFor(Number(local.year),Number(local.month)+i-2));
  const slug = location.pathname.split('/').filter(Boolean).at(-1);
  const matches = dates.filter(d=>d.slug===slug).sort((a,b)=>Math.abs(a.start-now)-Math.abs(b.start-now));
  return matches[0] || dates.find(d=>d.start+3*3600000>now) || dates.at(-1);
}
const event = chooseDate();
const pageUrl = new URL(root+event.slug+'/',location.origin);
const pin = new URLSearchParams();
if (token) pin.set('invite',token);
if (test) pin.set('test','1');
pageUrl.hash = pin.toString();
const api = test ? endpoint.replace('live-sequence','live-receipt-test') : endpoint;
const actionUrl = (action, credential=token) => {
  const url = new URL(api);
  url.search = new URLSearchParams({action,event:event.iso,...(credential?{token:credential}:{})});
  return url.href;
};
const longDate = format.format(event.start);
const shortDate = short.format(event.start);
document.querySelectorAll('[data-date]').forEach(element=>element.textContent=longDate);
document.querySelectorAll('[data-short-date]').forEach(element=>element.textContent=shortDate);
const day = Number(event.iso.slice(-2));
byId('ordinal').textContent=day+([11,12,13].includes(day%100)?'th':({1:'st',2:'nd',3:'rd'}[day%10]||'th'));
const share = byId('share-link');
share.value=pageUrl.href;
let guestToken = '';
try { guestToken = sessionStorage.getItem(guestKey+event.iso)||''; } catch {}
const calendarDate = date=>new Date(date).toISOString().replace(/[-:]|\.\d{3}/g,'');
const start = calendarDate(event.start);
const end = calendarDate(event.start+3600000);
const publicPage = new URL(pageUrl);
publicPage.hash='';
byId('google').href='https://calendar.google.com/calendar/render?'+new URLSearchParams({
  action:'TEMPLATE',text:'PREPHUB Live',dates:start+'/'+end,location:publicPage.href,details:'Open the event page to join PREPHUB Live. '+publicPage.href});
byId('ics').href=URL.createObjectURL(new Blob([['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//DPA Help Center//PREPHUB Live//EN','BEGIN:VEVENT',
  'UID:prephub-live-'+event.iso+'@dpahelpcenter.com','DTSTAMP:'+calendarDate(Date.now()),'DTSTART:'+start,'DTEND:'+end,
  'SUMMARY:PREPHUB Live','URL:'+publicPage.href,'END:VEVENT','END:VCALENDAR',''].join('\r\n')],{type:'text/calendar;charset=utf-8'}));
const form=byId('registration');
if (token) {
  byId('visitor-fields').hidden=true;
  for(const input of form.querySelectorAll('input')) input.required=false;
}
function updateClock() {
  const now=Date.now(), live=now>=event.start-10*60000&&now<event.start+3*3600000, past=now>=event.start+3*3600000;
  const seconds=Math.max(0,Math.floor((event.start-now)/1000));
  for(const [id,value] of Object.entries({days:Math.floor(seconds/86400),hours:Math.floor(seconds/3600)%24,minutes:Math.floor(seconds/60)%60,seconds:seconds%60})){
    byId(id).textContent=String(value).padStart(2,'0');
  }
  byId('countdown').hidden=live||past;
  form.hidden=live||past;
  document.querySelectorAll('[data-cta]').forEach(button=>{
    button.textContent=live?"We're live - Join now":past?'Watch the replay':button.dataset.cta==='hero'?"Save my seat, it's free":'Save my seat';
    button.href=live?actionUrl('event-join',token||guestToken):past?actionUrl('event-replay'):'#seat';
  });
}
document.querySelectorAll('[data-cta]').forEach(button=>button.addEventListener('click',event=>{
  if(button.getAttribute('href')!=='#seat')return;
  event.preventDefault();
  byId('seat').scrollIntoView({behavior:'smooth'});
}));
updateClock();
setInterval(updateClock,1000);
if(hash.get('seat')==='1')byId('seat').scrollIntoView();
// The video for this event, or the welcome video when there isn't one.
const getJson=url=>fetch(url).then(response=>response.ok?response.json():null).catch(()=>null);
getJson(actionUrl('event-info','')).then(async data=>{
  const source=data?.video||(await getJson('https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/webinar-public?id=7cc7ff7d-cba0-4192-88cb-ce6870ad9152'))?.webinar?.video_url;
  if(typeof source!=='string'||!/^https:\/\//.test(source))return;
  byId('event-video').playsInline=true;
  byId('event-video').src=source;
  byId('event-video').hidden=false;
  byId('video-placeholder').hidden=true;
}).catch(()=>{});
byId('copy').onclick=async()=>{
  try {await navigator.clipboard.writeText(share.value);byId('copy-status').textContent='Link copied.';}
  catch {share.select();byId('copy-status').textContent='Select and copy your link.';}
};
form.onsubmit=async e=>{
  e.preventDefault();
  const submit=e.submitter;
  submit.disabled=true;
  byId('registration-error').textContent='';
  try{
    const data=Object.fromEntries(new FormData(form));
    const response=await fetch(actionUrl('event-register'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result=await response.json();
    if(!response.ok||!result.ok)throw Error(result.error||'Your seat could not be saved. Please try again.');
    if(result.guestToken){
      guestToken=result.guestToken;
      try{sessionStorage.setItem(guestKey+event.iso,guestToken);}catch{}
      const personal=new URL(pageUrl);
      personal.hash=new URLSearchParams({invite:guestToken}).toString();
      share.value=personal.href;
    }
    byId('registered').textContent="You're registered for PREPHUB Live · "+longDate+" · 7 PM ET";
  }catch(error){byId('registration-error').textContent=error.message;}
  finally{submit.disabled=false;}
};
