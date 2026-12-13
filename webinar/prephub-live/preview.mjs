import {renderLivePiece,liveCalendar} from "./templates.mjs";
import {nextPrepHubWebinar,webinarLabel} from "../../manager/prephub-webinar-schedule.mjs";
import {planLiveDelivery,renderLiveDelivery} from "./delivery-plan.mjs";
const event=nextPrepHubWebinar();
const sample={event,first:"Jordan",email:"jordan@example.invalid",phone:"(555) 010-2020",register:"./?preview=1",
  join:"https://preview.example.invalid/live",replay:"https://preview.example.invalid/replay",
  unsubscribe:"https://preview.example.invalid/preferences",address:"30 N Gould St, Ste R, Sheridan, WY 82801",
  ...liveCalendar(event)};
const labels={"28d":"Email 1 · 4 weeks","21d":"Email 2 · 3 weeks","14d":"Email 3 · 2 weeks","7d":"Email 4 · 1 week",
  register:"Registration",confirmation:"Confirmation email",sms:"Text reminders",delivery:"Registration through replay"};
const toolbar=document.querySelector("#pieces");
const pane=document.querySelector("#piece");
const envelope=document.querySelector("#envelope");
document.querySelector("#preview-date").textContent=webinarLabel(event);

function showDelivery() {
  const deliveries = planLiveDelivery({
    event, registeredAt: event - 48 * 60 * 60 * 1000, smsOptIn: true,
    recordingReadyAt: event + 45 * 60 * 1000,
  });
  const note = document.createElement("p");
  note.textContent = "Simulated registration and recording. No messages are sent.";
  const list = document.createElement("ol");
  for (const delivery of deliveries) {
    const message = renderLiveDelivery(delivery, sample);
    const item = document.createElement("li");
    item.textContent = `${webinarLabel(delivery.at)} · ${delivery.channel.toUpperCase()} · ${message.subject ?? message.text}`;
    list.append(item);
  }
  pane.replaceChildren(note, list);
}

function show(key) {
  for(const button of toolbar.children) button.setAttribute("aria-pressed",String(button.dataset.piece===key));
  envelope.replaceChildren();
  if(key==="delivery") {
    envelope.hidden=true;
    showDelivery();
    return;
  }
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
