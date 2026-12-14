import { metric, visualBar } from "./digital-dashboard.mjs";

const view = document.querySelector("#funnelDashboard");
const funnel = document.querySelector("#funnelDashboardTab");
const customers = document.querySelector("#customerNurtureTab");
const directory = document.querySelector("#nurtureDirectory");
const stages = [
  ["new","New lead"],["contacted","Contacted"],["watched","Watched video or webinar"],["login","Logged in to PREPHUB"],
  ["25","25% readiness"],["50","50% readiness"],["75","75% readiness"],["100","100% readiness"],
  ["application","Application started"],["preapproved","Pre-approved"],["contract","Under contract"],["closed","Closed"]
];
const scorecards = [
  ["Email", [["email_delivered","Delivered"],["email_opened","Opened"],["email_clicked","Clicked"],["video_watched","Videos watched"]]],
  ["Daisy", [["calls_placed","Placed"],["calls_answered","Answered"],["calls_voicemail","Voicemail"],["transfers_answered","Transfers answered"],["transfers_missed","Transfers missed"],["opt_out","Opt-outs"]]],
  ["Text", [["texts_sent","Sent"],["texts_delivered","Delivered"],["texts_replied","Replies"],["texts_opted_out","Opt-outs"]]],
  ["PREPHUB Live", [["live_invites","Invited"],["webinar_registered","Registered"],["webinar_attended","Attended"],["webinar_replays","Replay views"]]],
  ["Instagram", [["comment_start","START"],["comment_prephub","PREPHUB"],["comment_started","STARTED"]]]
];
const day = 86_400_000;
const esc = value => String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const displayDate = date => date ? new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeZone:"America/New_York"}).format(new Date(date)) : "—";
let rows=[], drilldown=new Map(), requested=0;
const stageHit=(row,key)=>{
  if(row.milestones[key]) return true;
  if(/^(25|50|75|100)$/.test(key)) return row.historical_score>=Number(key);
  return ({application:row.application_started,preapproved:row.preapproved,contract:row.under_contract,closed:row.closed})[key]===true;
};

view.innerHTML=`<h3>Funnel Dashboard</h3><form data-filters style="display:flex;gap:12px;flex-wrap:wrap;margin:12px 0">
  <label>Leads from <input type="date" name="from"></label><label>Through <input type="date" name="to"></label>
  <label>Track <select name="track"><option value="">All</option><option value="prephub">PREPHUB</option><option value="dpa">DPA</option><option value="welcome-back">Welcome-back</option></select></label>
  <label>State <select name="state"><option value="">All</option><option value="FL">FL</option><option value="GA">GA</option><option value="unknown">Unknown</option></select></label>
  <label>Source or campaign <input type="search" name="source" maxlength="100"></label>
  <button class="secondary">Apply</button><button class="secondary" type="button" data-manychat-filter>ManyChat</button></form>
  <details data-manychat-log><summary>ManyChat request log</summary><div data-manychat-log-results></div></details>
  <p>Dates select when the leads entered. Conversion and stage time use recorded activity. Missing stage timestamps are excluded from averages.</p>
  <p role="status" data-funnel-status></p><p data-intake-check hidden></p><div class="digital-flow" data-funnel-flow></div><div data-funnel-results></div>`;
const modal=document.createElement("dialog");
modal.className="call-history";
modal.innerHTML=`<header><h2 data-label></h2><button type="button" data-close aria-label="Close funnel lead list">×</button></header><div data-detail></div>`;
document.body.append(modal);
modal.querySelector("[data-close]").onclick=()=>modal.close();

function count(id,label,leads,value=leads.length) {
  drilldown.set(id,{label,leads});
  return `<button class="prep-history-button" type="button" aria-label="${esc(label)}: ${value}" data-funnel-number="${esc(id)}">${value}</button>`;
}

function report() {
  drilldown=new Map();
  const flow=view.querySelector("[data-funnel-flow]");
  if(!flow.children.length) for(const [,label] of stages){
    const row=document.createElement("div");
    const text=document.createElement("label");
    text.textContent=label+" ";
    const value=document.createElement("b");
    value.dataset.digitalValue="";
    text.append(value);
    row.append(text);
    flow.append(row);
  }
  const table=stages.map(([key,label],index)=>{
    const achieved=rows.filter(row=>stageHit(row,key));
    const line=flow.children[index];
    metric(line.querySelector("b"),achieved.length.toLocaleString("en-US"));
    visualBar(line.firstElementChild,rows.length?100*achieved.length/rows.length:0,{className:"digital-stage-bar"});
    const previous=index?rows.filter(row=>stageHit(row,stages[index-1][0])):[];
    const advanced=previous.filter(row=>stageHit(row,key));
    const drop=previous.filter(row=>!stageHit(row,key));
    const next=stages[index+1]?.[0];
    const times=next ? achieved.flatMap(row=>{
      const start=Date.parse(row.milestones[key]),end=Date.parse(row.milestones[next]);
      return Number.isFinite(start)&&end>=start ? [{row,days:(end-start)/day}] : [];
    }) : [];
    const conversion=previous.length?(100*advanced.length/previous.length).toFixed(1)+"%":"—";
    const average=times.length?(times.reduce((sum,item)=>sum+item.days,0)/times.length).toFixed(1):"—";
    const percent=previous.length?count("conversion-"+key,label+" conversion",advanced,conversion):"—";
    const time=times.length?count("average-"+key,label+" average days",times.map(item=>item.row),average):"—";
    return `<tr><th scope="row">${label}</th><td>${count("stage-"+key,label,achieved)}</td>
      <td>${percent}</td><td>${index?count("drop-"+key,"Stopped before "+label,drop):"—"}</td><td>${time}</td></tr>`;
  }).join("");
  const channels=scorecards.map(([group,metrics])=>`<section><h4>${group}</h4><ul>${metrics.map(([key,label])=>{
    const matched=rows.filter(row=>Number(row.channels[key])>0);
    const total=matched.reduce((sum,row)=>sum+Number(row.channels[key]),0);
    return `<li>${label} · ${count(key,group+" "+label,matched,total)}</li>`;
  }).join("")}</ul></section>`).join("");
  const dpaRows=rows.filter(row=>row.primary_track==="dpa");
  const dpaJourney=[
    ["100% readiness",dpaRows.filter(row=>stageHit(row,"100"))],
    ["Watched the DPA workshop",dpaRows.filter(row=>row.channels.dpa_workshop_watched===true)],
    ["Opened the application",dpaRows.filter(row=>row.channels.dpa_app_opened===true)],
    ["Submitted the application",dpaRows.filter(row=>row.channels.dpa_app_submitted===true)]
  ].map(([label,items],i)=>`<li>${label} · ${count("dpa-journey-"+i,label,items)}</li>`).join("");
  const stuck=rows.filter(row=>!stageHit(row,"closed")&&Date.now()-Date.parse(row.last_progress)>=7*day);
  view.querySelector("[data-funnel-results]").innerHTML=`<div style="overflow:auto"><table class="table"><thead><tr>
    <th>Stage</th><th>Reached</th><th>From prior stage</th><th>Drop-off</th><th>Avg. days to next</th></tr></thead><tbody>${table}</tbody></table></div>
    <h4>100% DPA readiness journey</h4><ul>${dpaJourney}</ul>
    <h4>No progress in 7+ days · ${count("stuck","Stuck leads",stuck)}</h4>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:16px">${channels}</div>`;
}

async function load() {
  const request=++requested;
  const status=view.querySelector("[data-funnel-status]");
  const filters=new FormData(view.querySelector("[data-filters]"));
  const params=Object.fromEntries(["from","to","track","state","source"].map(key=>["p_"+key,String(filters.get(key)||"").trim()||null]));
  if(params.p_from&&params.p_to&&params.p_from>params.p_to){status.textContent="Choose an end date on or after the start date.";return;}
  status.textContent="Loading funnel…";
  const intakeCheck=view.querySelector("[data-intake-check]");
  intakeCheck.hidden=true;
  void supabaseClient.rpc("prephub_manager_intake_check").then(({data,error})=>{
    if(request!==requested||error||!data)return;
    intakeCheck.textContent="Last 48 hours: "+data.saved+" customer assessments · "+data.engaged+" signed in. Owner/test: "+data.test_saved+" saved · "+data.test_engaged+" signed in (excluded from customer totals).";
    intakeCheck.hidden=false;
  }).catch(()=>{});
  try {
    const all=[];
    for(let offset=0;;offset+=500){
      const {data,error}=await supabaseClient.rpc("prephub_funnel_rows",{...params,p_offset:offset});
      if(error) throw Error("The funnel could not be loaded. Try refreshing.");
      if(request!==requested)return;
      all.push(...data.slice(0,500));
      if(data.length<=500)break;
    }
    if(all.length){
      const {data:counts,error}=await supabaseClient.rpc("prephub_sms_manager_funnel",{p_leads:all.map(row=>row.lead_id)});
      if(error)throw Error("Text activity could not be loaded. Try refreshing.");
      const perLead=new Map(counts.map(item=>[item.lead_id,item]));
      for(const row of all)Object.assign(row.channels,perLead.get(row.lead_id)||{});
    }
    if(request!==requested)return;
    rows=all;report();
    status.textContent=rows.length+" leads in this selection";
  } catch(error) {if(request===requested)status.textContent=error.message;}
}

funnel.onclick=()=>{
  directory.hidden=true;view.hidden=false;
  funnel.setAttribute("aria-selected","true");customers.setAttribute("aria-selected","false");
  void load();
};
customers.onclick=()=>{
  directory.hidden=false;view.hidden=true;
  funnel.setAttribute("aria-selected","false");customers.setAttribute("aria-selected","true");
};
view.querySelector("form").onsubmit=event=>{event.preventDefault();void load();};
view.querySelector("[data-manychat-filter]").onclick=()=>{
  view.querySelector('[name="source"]').value="ManyChat";
  void load();
};
const manyChatLog=view.querySelector("[data-manychat-log]");
manyChatLog.addEventListener("toggle",async()=>{
  if(!manyChatLog.open)return;
  const results=manyChatLog.querySelector("[data-manychat-log-results]");
  results.textContent="Loading requests…";
  try {
    const {data,error}=await supabaseClient.rpc("manychat_recent_requests");
    if(error)throw error;
    results.innerHTML=data.length?`<div style="overflow:auto"><table class="table"><thead><tr>
      <th>Received</th><th>Result</th><th>Source</th><th>Interest</th><th>Request ID</th></tr></thead><tbody>
      ${data.map(row=>`<tr><td>${esc(new Date(row.received_at).toLocaleString("en-US",{timeZone:"America/New_York"}))} ET</td>
        <td>${esc(row.http_status)} · ${esc(row.result.replaceAll("_"," "))}${row.is_test?" · Test":""}</td>
        <td>${esc(row.source||"—")}</td><td>${esc(row.interest||"—")}</td><td>${esc(row.request_id)}</td></tr>`).join("")}
      </tbody></table></div>`:"No ManyChat requests recorded yet.";
  }catch{results.textContent="Could not load ManyChat requests. Close and reopen the log to retry.";}
});
view.addEventListener("click",event=>{
  const id=event.target.closest("[data-funnel-number]")?.dataset.funnelNumber;
  if(!id||!drilldown.has(id))return;
  const item=drilldown.get(id);
  modal.querySelector("[data-label]").textContent=item.label;
  modal.querySelector("[data-detail]").innerHTML=item.leads.length?`<ul>${item.leads.map(row=>`<li>
    <button type="button" class="prep-history-button" data-nurture-lead="${esc(row.lead_id)}" data-nurture-name="${esc(row.name)}">${esc(row.name||"Lead")}</button>
    · ${esc(row.state.toUpperCase())} · ${esc(row.source)} · last progress ${esc(displayDate(row.last_progress))}</li>`).join("")}</ul>`:"<p>No leads to show.</p>";
  if(!modal.open)modal.showModal();
});
