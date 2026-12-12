import {renderLivePiece,liveCalendar} from "./templates.mjs?v=mobile-phone";
import {nextPrepHubWebinar} from "../../manager/prephub-webinar-schedule.mjs";

const pane = document.querySelector("#live-registration");
const attribution = new URLSearchParams(location.hash.slice(1));
const invite = attribution.get("invite");
const dotAttribution = attribution.get("dot");
const preview = new URLSearchParams(location.search).get("preview")==="1";
const service = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-live-registration";
const event=nextPrepHubWebinar();
const source=new URLSearchParams(location.search).get("utm_source")==="instagram"?"instagram":"website";

async function request(action, extra = {}) {
  const response=await fetch(service,{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({action,invite,...extra})
  });
  const result=await response.json();
  if(!response.ok) throw Error(result.error||"PREPHUB Live is temporarily unavailable.");
  return result;
}

function renderRegistration(details) {
  pane.classList.toggle("public-webinar",details.publicRegistration===true);
  const calendar=liveCalendar(details.event);
  pane.innerHTML=renderLivePiece("register",{...details,...calendar}).html;
  const form=pane.querySelector("form");
  const status=pane.querySelector("[role=status]");
  if(preview) status.textContent="Preview only. This form does not reserve a spot or send a message.";
  if(details.publicRegistration||!details.phone) form.elements.sms_consent.closest("label").remove();
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    const submit=event.submitter;
    submit.disabled=true;
    status.textContent=preview?"Preview only.":"Reserving your spot…";
    const fields=Object.fromEntries(new FormData(form));
    try {
      const confirmation=preview ? {...details,join:"",...calendar}
        : await request(invite?"register":"public_register",{firstName:fields.first_name,email:fields.email,phone:fields.phone,question:fields.question,smsConsent:fields.sms_consent==="on",event:details.event,source,dot_attribution:dotAttribution});
      pane.innerHTML=renderLivePiece("confirmation",{...details,...calendar,...confirmation}).html;
    } catch(error) {
      status.textContent=error.message;
      submit.disabled=false;
    }
  });
}

if(preview) renderRegistration({event,first:"Jordan",email:"jordan@example.invalid",phone:"(555) 010-2020"});
else if(invite) request("details").then(renderRegistration).catch(error=>{pane.querySelector("p").textContent=error.message;});
else request("public_details").then(renderRegistration).catch(error=>{pane.querySelector("p").textContent=error.message;});
