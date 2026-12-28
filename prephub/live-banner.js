// PREPHUB Live banner on My PREPHUB. Last Tuesday of every month, 7–8 PM Eastern.
(()=>{
const LINK='dpahelpcenter.com/prephub-live',URL_='https://www.dpahelpcenter.com/prephub-live/',HOUR=3600000;
const eastern=(date,options)=>new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',...options}).format(date);
function eventFor(year,month){
  const noon=new Date(Date.UTC(year,month+1,0,17));
  noon.setUTCDate(noon.getUTCDate()-(noon.getUTCDay()+5)%7);
  const offset=12-Number(eastern(noon,{hour:'2-digit',hourCycle:'h23'}))+5;
  const y=noon.getUTCFullYear(),m=noon.getUTCMonth(),d=noon.getUTCDate();
  return {start:Date.UTC(y,m,d,19+offset),day:Date.UTC(y,m,d),stamp:noon.toISOString().slice(0,10).replace(/-/g,'')};
}
function nextEvent(now=Date.now()){
  const [month,year]=eastern(now,{year:'numeric',month:'numeric'}).split('/').map(Number);
  return [0,1].map(i=>eventFor(year,month-1+i)).find(event=>now<event.start+HOUR);
}
function state(now=Date.now()){
  const event=nextEvent(now),[month,day,year]=eastern(now,{year:'numeric',month:'numeric',day:'numeric'}).split('/').map(Number);
  const days=Math.round((event.day-Date.UTC(year,month-1,day))/864e5),live=now>=event.start-600000;
  return {event,live,when:live?'Live now':days===0?'Tonight':days===1?'Tomorrow':'In '+days+' days',date:eastern(event.start,{weekday:'long',month:'long',day:'numeric'})};
}
const details='One hour, live. Share your wins, ask Doug your questions and stay on track. Open this page to join: '+URL_;
function googleLink(event){
  return 'https://calendar.google.com/calendar/render?'+new URLSearchParams({action:'TEMPLATE',text:'PREPHUB Live with Doug',dates:event.stamp+'T190000/'+event.stamp+'T200000',ctz:'America/New_York',recur:'RRULE:FREQ=MONTHLY;BYDAY=-1TU',location:URL_,details});
}
function calendarFile(event){
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//DPA Help Center//PREPHUB Live//EN','BEGIN:VTIMEZONE','TZID:America/New_York','BEGIN:STANDARD','DTSTART:20071104T020000','RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU','TZOFFSETFROM:-0400','TZOFFSETTO:-0500','END:STANDARD','BEGIN:DAYLIGHT','DTSTART:20070311T020000','RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU','TZOFFSETFROM:-0500','TZOFFSETTO:-0400','END:DAYLIGHT','END:VTIMEZONE','BEGIN:VEVENT','UID:prephub-live-monthly@dpahelpcenter.com','DTSTAMP:'+new Date().toISOString().replace(/[-:]|\.\d{3}/g,''),'DTSTART;TZID=America/New_York:'+event.stamp+'T190000','DTEND;TZID=America/New_York:'+event.stamp+'T200000','RRULE:FREQ=MONTHLY;BYDAY=-1TU','SUMMARY:PREPHUB Live with Doug','LOCATION:'+URL_,'DESCRIPTION:'+details.replace(/,/g,'\\,'),'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:PREPHUB Live starts in 1 hour','TRIGGER:-PT1H','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
}
if(typeof module!=='undefined'){module.exports={nextEvent,state,googleLink,calendarFile};return;}
const intro=document.querySelector('[data-panel="overview"] .intro');
if(!intro)return;
const style=document.createElement('style');
style.textContent=`#homebuyer-credit-staging .live-bar{background:#021124;color:#fff;border-radius:4px;padding:24px 26px;margin:20px 0 22px}
#homebuyer-credit-staging .live-bar p{margin:0;max-width:720px;color:#d5dceb;font-size:16px;line-height:1.5}
#homebuyer-credit-staging .live-bar .live-kicker{font-size:12px;letter-spacing:.14em;color:#fff;margin-bottom:9px}
#homebuyer-credit-staging .live-bar h2{margin:0 0 10px;color:#fff;font-size:30px;font-weight:400;letter-spacing:-.035em;line-height:1.2}
#homebuyer-credit-staging .live-bar h2 span{display:inline-block;background:#d22630;border-radius:3px;padding:4px 10px;margin-left:10px;font-size:15px;letter-spacing:0;vertical-align:middle}
#homebuyer-credit-staging .live-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}#homebuyer-credit-staging .live-row[hidden]{display:none}
#homebuyer-credit-staging .live-row :is(a,button){display:inline-flex;align-items:center;min-height:46px;border:1px solid rgba(255,255,255,.55);border-radius:3px;background:none;color:#fff;font:inherit;font-size:16px;font-weight:400;padding:10px 18px;text-decoration:none;cursor:pointer}
#homebuyer-credit-staging .live-row a.live-main{background:#d22630;border-color:#d22630}
#homebuyer-credit-staging .live-row :is(a,button):focus-visible{outline:2px solid #fff;outline-offset:3px}
#homebuyer-credit-staging .live-bar .live-link{margin-top:14px;font-size:15px}#homebuyer-credit-staging .live-link b{color:#fff;user-select:all;overflow-wrap:anywhere}
@media(max-width:600px){#homebuyer-credit-staging .live-bar{padding:20px 18px}#homebuyer-credit-staging .live-bar h2{font-size:25px}#homebuyer-credit-staging .live-bar h2 span{margin:8px 0 0;display:table}#homebuyer-credit-staging .live-row :is(a,button){width:100%;justify-content:center}}`;
document.head.append(style);
const bar=document.createElement('div');
bar.className='live-bar';
bar.innerHTML=`<p class="live-kicker">PREPHUB LIVE · LAST TUESDAY OF EVERY MONTH</p><h2><b style="font-weight:400"></b><span></span></h2><p>You don’t have to do this alone. Come share your wins, ask Doug your questions, and stay on track with people buying their first home just like you. One hour. Free. Bring a friend.</p><div class="live-row"><a class="live-main" href="/prephub-live/" target="_blank" rel="noopener"></a><button type="button" data-live="calendar" aria-expanded="false" aria-controls="live-calendars">Add to my calendar</button><button type="button" data-live="copy">Copy my link</button></div><div class="live-row" id="live-calendars" hidden><a data-live="google" target="_blank" rel="noopener">Google Calendar</a><button type="button" data-live="file">Apple or Outlook</button></div><p class="live-link">Same link every month: <b>${LINK}</b></p>`;
const find=name=>bar.querySelector('[data-live="'+name+'"]');
let current;
function update(){
  current=state();
  bar.querySelector('h2 b').textContent=current.date+', 7:00 PM ET';
  bar.querySelector('h2 span').textContent=current.when;
  bar.querySelector('.live-main').textContent=current.live?'Join now':'Save my seat';
  find('google').href=googleLink(current.event);
}
find('calendar').onclick=()=>{const row=bar.querySelector('#live-calendars');row.hidden=!row.hidden;find('calendar').setAttribute('aria-expanded',String(!row.hidden));};
find('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(URL_);find('copy').textContent='✓ Copied';setTimeout(()=>{find('copy').textContent='Copy my link';},2500);}
  catch{getSelection().selectAllChildren(bar.querySelector('.live-link b'));}
};
find('file').onclick=()=>{
  const url=URL.createObjectURL(new Blob([calendarFile(current.event)],{type:'text/calendar;charset=utf-8'})),link=document.createElement('a');
  link.href=url;link.download='PREPHUB-Live.ics';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
};
update();
setInterval(update,30000);
(document.querySelector('.steps-tour')||intro).after(bar);
})();
