import { pieces } from './prephub-live-sequence.mjs';

const panel = document.querySelector('#prephub-live-marketing');
const format = day => new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
  .format(new Date(day+'T12:00:00Z'))+' · 7 PM ET';
const node = (tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
let state;
async function request(change=null) {
  const {data,error}=await supabaseClient.rpc('prephub_live_sequence_manager',{p_change:change});
  if(error)throw Error(error.message);
  return data;
}
function summaryList(container, rows, label) {
  container.replaceChildren();
  container.setAttribute('aria-label',label);
  for(const row of rows)container.append(node('li',row));
}
function render(data) {
  state=data;
  panel.querySelector('[data-next]').textContent=format(data.event);
  const room=panel.querySelector('[data-room]');
  room.hidden=!data.room;
  if(data.room)room.href=data.room;
  panel.querySelector('[data-enabled]').checked=data.enabled;
  const event=panel.querySelector('[data-event]');
  const selected=event.value||data.event;
  const dates=[...new Set([...data.dates,...data.events.map(e=>e.event_date)])];
  event.replaceChildren(...dates.map(day=>new Option(format(day),day)));
  event.value=dates.includes(selected)?selected:data.event;
  panel.querySelector('[data-replay]').value=data.replays[event.value]||'';
  panel.querySelector('[data-video-url]').value=data.video||'';
  summaryList(panel.querySelector('[data-dates]'),data.dates.map(format),'Upcoming PREPHUB Live dates');
  summaryList(panel.querySelector('[data-log]'),data.log.map(r=>[r.event_date,r.piece,r.channel,r.status,
    new Date(r.created_at).toLocaleString('en-US',{timeZone:'America/New_York'}),'ET'].join(' · ')),'Recent sends');
  summaryList(panel.querySelector('[data-metrics]'),data.events.map(r=>{
    const rate=r.registrations?Math.round(100*r.registered_attendees/r.registrations)+'%':'—';
    return [r.event_date,r.invites+' invites',r.opens+' opens',r.clicks+' clicks',r.registrations+' registrations',
      r.attendees+' attendees',r.joins+' joins',rate+' show rate',r.replay_views+' replay-link opens',r.finished+' finished a step within 7 days'].join(' · ');
  }),'PREPHUB Live and Dot metrics');
  const editors=panel.querySelector('[data-templates]');
  editors.replaceChildren();
  for(const [key,[channel,subject,body]] of Object.entries(pieces)){
    const details=document.createElement('details');
    details.dataset.piece=key;
    details.append(node('summary',key+' · '+channel));
    if(channel==='email'){
      const label=node('label','Subject'), input=document.createElement('input');
      input.name='subject';input.maxLength=180;input.value=data.templates[key]?.subject??subject;
      label.append(input);details.append(label);
    }
    const label=node('label','Message'),input=document.createElement('textarea');
    input.name='body';input.maxLength=1800;input.rows=4;input.value=data.templates[key]?.body??body;
    label.append(input);details.append(label);editors.append(details);
  }
}
async function update(change) {
  const status=panel.querySelector('[role=status]');
  try {render(await request(change));status.textContent=change?'Saved.':'';}
  catch(error){status.textContent=error.message;}
}
panel.querySelector('[data-load]').onclick=()=>update(null);
panel.querySelector('[data-toggle]').onclick=()=>update({enabled:panel.querySelector('[data-enabled]').checked});
panel.querySelector('[data-event]').onchange=e=>{panel.querySelector('[data-replay]').value=state?.replays[e.target.value]||'';};
panel.querySelector('[data-save-replay]').onclick=()=>update({event:panel.querySelector('[data-event]').value,replay:panel.querySelector('[data-replay]').value.trim()});
panel.querySelector('[data-save-templates]').onclick=()=>{
  const templates=Object.fromEntries([...panel.querySelectorAll('[data-piece]')].map(el=>[el.dataset.piece,
    Object.fromEntries([...el.querySelectorAll('input,textarea')].map(input=>[input.name,input.value.trim()]))]));
  void update({templates});
};
window.prepHubLiveCalendar=async container=>{
  try {
    const data=await request();
    summaryList(container,data.dates.map(format),'Upcoming PREPHUB Live dates');
  }catch {container.replaceChildren(node('li','PREPHUB Live dates are unavailable.'));}
};
const view=panel.closest('#view-marketing');
const openObserver=new MutationObserver(()=>{if(view.classList.contains('active')&&!state)void update(null);});
openObserver.observe(view,{attributes:true,attributeFilter:['class']});

panel.querySelector('[data-video-save]').onclick=async event=>{
  const button=event.currentTarget;
  const status=panel.querySelector('[role=status]');
  button.disabled=true;
  try{
    const file=panel.querySelector('[data-video-file]').files[0];
    let video=panel.querySelector('[data-video-url]').value.trim();
    if(file){
      if(!['video/mp4','video/webm'].includes(file.type)||file.size>50*1024*1024)throw Error('Choose an MP4 or WebM up to 50 MB.');
      const bucket=supabaseClient.storage.from('prephub-live-event-media');
      const path=crypto.randomUUID()+(file.type==='video/mp4'?'.mp4':'.webm');
      const {error}=await bucket.upload(path,file,{contentType:file.type});
      if(error)throw Error(error.message);
      video=bucket.getPublicUrl(path).data.publicUrl;
      panel.querySelector('[data-video-file]').value='';
    }
    await update({video});
  }catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
};
