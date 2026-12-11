import "./owner-reminders.js";

const inbox = document.querySelector("#prephubTextsInbox");
const button = inbox.querySelector("[data-texts-open]");
const dialog = document.createElement("dialog");
dialog.className = "call-history";
document.body.append(dialog);
const esc = text => String(text ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
let selected = null;
async function rpc(name,args={}) {
  const {data,error}=await supabaseClient.rpc(name,args);
  if(error)throw Error(error.message);
  return data;
}
async function show() {
  if(!dialog.open)dialog.showModal();
  dialog.innerHTML='<header><h2>Texts inbox</h2><form method="dialog"><button>Close</button></form></header><p role="status">Loading texts…</p>';
  try {
    const {threads,enabled,messages}=await rpc("prephub_sms_manager_inbox",{p_lead:selected});
    dialog.insertAdjacentHTML("beforeend",`<div style="display:grid;grid-template-columns:minmax(150px,1fr) 2fr;gap:16px;margin:12px">
      <nav aria-label="Text threads">${threads.map(t=>`<p><button type="button" class="secondary" data-thread="${esc(t.lead_id)}">${esc(t.name)}${t.unread?" · Needs reply":""}</button></p>`).join("")||"<p>No inbound texts yet.</p>"}</nav>
      <section aria-label="Selected conversation">${messages.map(m=>`<p><strong>${m.direction==="inbound"?"Lead":"DPA Help Center"}</strong> · ${esc(new Date(m.at).toLocaleString())}<br>${esc(m.body||m.subject)} <small>${esc(m.status)}</small></p>`).join("")}
      ${selected?`<form data-reply><label>Reply <textarea name="body" maxlength="350" required ${enabled?"":"disabled"}></textarea></label>
      <button ${enabled?"":"disabled"}>Queue reply</button></form><button type="button" class="secondary" data-handled>Mark handled and resume nurture</button>`:"<p>Select a conversation.</p>"}
      </section></div>`);
    const status=dialog.querySelector("[role=status]");
    status.textContent=enabled?"Replies follow consent and local delivery hours.":"Lead texting is paused for review.";
    dialog.querySelectorAll("[data-thread]").forEach(item=>item.onclick=()=>{selected=item.dataset.thread;void show();});
    const form=dialog.querySelector("[data-reply]");
    if(form)form.onsubmit=async(event)=>{
      event.preventDefault();form.querySelector("button").disabled=true;
      try{await rpc("prephub_sms_manager_reply",{p_lead:selected,p_body:new FormData(form).get("body"),p_request:crypto.randomUUID()});await show();}
      catch(error){status.textContent=error.message;form.querySelector("button").disabled=false;}
    };
    const handled=dialog.querySelector("[data-handled]");
    if(handled)handled.onclick=async()=>{
      handled.disabled=true;
      try{await rpc("prephub_sms_manager_handled",{p_lead:selected});await show();}
      catch(error){status.textContent=error.message;handled.disabled=false;}
    };
  }catch(error){dialog.querySelector("[role=status]").textContent=error.message;}
}
button.onclick=()=>{selected=null;void show();};

const link=location.hash.match(/^#sms-thread=([0-9a-f-]{36})$/i);
if(link){
  const openThread=()=>{if(typeof managerSession!=="undefined"&&managerSession&&!dialog.open){selected=link[1];void show();}};
  document.addEventListener("network-manager-ready",openThread,{once:true});
  const watch=setInterval(()=>{openThread();if(dialog.open)clearInterval(watch);},1000);
  setTimeout(()=>clearInterval(watch),20000);
}
