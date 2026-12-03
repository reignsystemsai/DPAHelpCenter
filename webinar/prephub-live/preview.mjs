import {renderLivePiece,liveCalendar} from "./templates.mjs";
import {nextPrepHubWebinar,webinarLabel} from "../../manager/prephub-webinar-schedule.mjs";
const event=nextPrepHubWebinar();
const sample={event,first:"Jordan",email:"jordan@example.invalid",phone:"(555) 010-2020",register:"./?preview=1",
  join:"#preview",unsubscribe:"#preview",...liveCalendar(event)};
const labels={"28d":"Email 1 · 4 weeks","21d":"Email 2 · 3 weeks","14d":"Email 3 · 2 weeks","7d":"Email 4 · 1 week",
  register:"Registration",confirmation:"Confirmation email",sms:"Text reminders"};
const toolbar=document.querySelector("#pieces");
const pane=document.querySelector("#piece");
const envelope=document.querySelector("#envelope");
document.querySelector("#preview-date").textContent=webinarLabel(event);
function show(key) {
  for(const button of toolbar.children) button.setAttribute("aria-pressed",String(button.dataset.piece===key));
  envelope.replaceChildren();
  const view=renderLivePiece(key,sample);
  for(const line of [view.subject,view.preheader].filter(Boolean)) {
    const p=document.createElement("p");p.textContent=line;envelope.append(p);
  }
  envelope.hidden=!view.subject;
  if(key==="register") {
    const frame=document.createElement("iframe");
    frame.title="Registration page preview";
    frame.src="./?preview=1";
    pane.replaceChildren(frame);
  } else {
    pane.innerHTML=view.html;
  }
}
for(const [key,label] of Object.entries(labels)) {
  const button=document.createElement("button");
  button.type="button";button.dataset.piece=key;button.textContent=label;
  button.onclick=()=>show(key);
  toolbar.append(button);
}
show("28d");
