import { templates, templateKey } from "./nurture-templates.mjs?v=5";

const panel = document.querySelector("#nurtureDirectory");
const tracks = {
  prephub: "PREPHUB track",
  dpa: "DPA track",
  "welcome-back": "Welcome-back",
  "webinar-buildup": "Webinar buildup",
  "webinar-registered": "Webinar registered"
};
const steps = {
  "welcome-sms": "Welcome text", "welcome-call": "Welcome call", "watch-no-login": "Watched without login call",
  "day-3": "Day 3 call", "day-10": "Day 10 call", "month-call": "Monthly call", "legacy-call": "Welcome-back call",
  "stalled-7": "7-day inactivity call", "stalled-14": "14-day inactivity call",
  "ready-call": "DPA handoff call", "doug-credit": "Credit repair follow-up"
};
const labels = { email:"Email", sms:"Text", text:"Text", call:"Daisy call", "helux-call":"Helux call",
  step:"Nurture step", video:"Video", webinar:"Webinar", instagram:"Instagram" };
const esc = value => String(value ?? "").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
const title = value => String(value ?? "").replace(/^prephub_autopilot_/,"").replace(/[_-]+/g," ");
const date = value => value ? new Date(value).toLocaleString("en-US",{timeZone:"America/New_York",dateStyle:"medium",timeStyle:"short"})+" ET" : "—";
const step = key => templates[templateKey(key || "")]?.[0] || steps[key] || title(key) || "Unscheduled";
const options = values => Object.entries(values).map(([value,label])=>`<option value="${esc(value)}">${esc(label)}</option>`).join("");

async function rpc(name, params) {
  const {data,error} = await supabaseClient.rpc(name,params);
  if (error) throw Error("Could not load nurture activity.");
  return data;
}

panel.innerHTML = `<h3>Customer nurture</h3>
  <div style="display:flex;gap:12px;flex-wrap:wrap;margin:12px 0">
    <label>Track <select data-track><option value="">All tracks</option>${options(tracks)}</select></label>
    <label>Step <select data-step><option value="">All steps</option>
      ${options({...Object.fromEntries(Object.entries(templates).map(([key,copy])=>[key==="monthly"?"month-email":key,copy[0]])),...steps})}</select></label>
    <button class="secondary" type="button" data-refresh>Refresh</button>
  </div><p role="status" data-directory-status></p><div style="overflow:auto" data-directory></div>
  <button class="secondary" type="button" data-next hidden>More leads</button>`;

const dialog = document.createElement("dialog");
dialog.className = "call-history";
dialog.innerHTML = `<header><h2 data-name>Nurture activity</h2>
  <button type="button" aria-label="Close nurture activity" data-close>×</button></header>
  <p data-membership></p><p data-up-next></p><section data-readiness-journey hidden></section>
  <form data-comment><label>Record Instagram comment
    <select name="keyword" required><option value="">Choose keyword</option><option>START</option><option>PREPHUB</option><option>STARTED</option></select>
  </label><button type="submit">Save comment</button><span role="status" data-comment-status></span></form>
  <p role="status" data-status></p>
  <div data-events></div><button type="button" data-older hidden>Older activity</button>`;
document.body.append(dialog);
const node = selector => dialog.querySelector(selector);
let rows = [], leadId, cursor, offset = 0, listRequest = 0, eventRequest = 0;

function leadTable(rows) {
  return rows.length ? `<table class="table"><thead><tr><th>Lead</th><th>Tracks</th><th>Next step</th><th>Status</th><th>Emails</th><th>Calls</th></tr></thead><tbody>
    ${rows.map(row=>`<tr><td><button class="prep-history-button" type="button" data-nurture-lead="${esc(row.lead_id)}" data-nurture-name="${esc(row.name)}">${esc(row.name || "View lead")}</button></td>
    <td>${row.tracks.map(track=>esc(tracks[track]||track)).join(" · ")}</td><td>${esc(step(row.next_step))}<br><small>${esc(date(row.next_at))}</small></td>
    <td>${esc(title(row.step_status)||"—")}</td><td>${row.emails} · ${row.engaged_emails} opened or clicked</td><td>${row.calls} · ${row.transfers} transfers</td></tr>`).join("")}</tbody></table>`
    : "<p>No leads match these filters.</p>";
}

async function directory(append = false) {
  const request = ++listRequest;
  panel.querySelector("[data-directory-status]").textContent = "Loading leads…";
  try {
    const result = await rpc("prephub_nurture_directory",{
      p_track:panel.querySelector("[data-track]").value || null,
      p_step:panel.querySelector("[data-step]").value || null,
      p_offset:append?offset:0
    });
    if (request!==listRequest) return;
    rows = [...(append?rows:[]),...result.slice(0,50)];
    offset = rows.length;
    panel.querySelector("[data-next]").hidden = result.length<=50;
    panel.querySelector("[data-directory]").innerHTML = leadTable(rows);
    panel.querySelector("[data-directory-status]").textContent = rows.length + " leads shown";
  } catch(error) {
    if (request===listRequest) panel.querySelector("[data-directory-status]").textContent = error.message;
  }
}

function transcript(lines) {
  return lines?.length ? `<details><summary>View transcript · ${lines.length} turns</summary>
    <pre>${esc(lines.map(line=>String(line.role).toUpperCase()+": "+line.text).join("\n\n"))}</pre></details>` : "";
}

function eventMarkup(event) {
  const d=event.detail || {};
  const email = event.kind==="email" && d.direction==="outbound";
  const opened = d.opened === true || d.status==="opened";
  const details = [
    email && ["delivered","opened","clicked"].includes(d.status) ? "Delivered" : null,
    email && opened && d.status!=="opened" ? "Opened" : null,
    d.keyword ? "Keyword "+d.keyword : null,
    Number.isFinite(d.seconds) && d.seconds>0 ? d.seconds+" seconds" : null,
    Number.isFinite(d.watched_percent) && d.watched_percent>0 ? d.watched_percent+"% watched" : null,
    d.transfer ? "Transfer "+title(d.transfer)+(d.transfer_seconds?" · "+d.transfer_seconds+" seconds":"") : null
  ].filter(Boolean).join(" · ");
  return `<article><h3>${esc(labels[event.kind]||title(event.kind))} · ${esc(d.label||d.step&&step(d.step)||title(d.status)||"Recorded")}</h3>
    <small>${esc(date(event.event_at))}${d.status?" · "+esc(title(d.status)):""}${details?" · "+esc(details):""}</small>
    ${d.summary?`<p>${esc(d.summary)}</p>`:""}
    ${transcript(d.transcript)}
    ${event.kind==="helux-call"?`<button type="button" data-provider-call="${esc(d.id)}">Load Helux transcript</button><div data-provider-result></div>`:""}
  </article>`;
}

async function events(append = false) {
  const request = ++eventRequest;
  node("[data-status]").textContent = "Loading touches…";
  try {
    const result=await rpc("prephub_nurture_timeline",{p_lead:leadId,p_before:append?cursor?.event_at:null,p_before_key:append?cursor?.event_id:null});
    if (request!==eventRequest) return;
    const page=result.slice(0,50);
    if (!append) node("[data-events]").replaceChildren();
    node("[data-events]").insertAdjacentHTML("beforeend",page.map(eventMarkup).join(""));
    cursor=page.at(-1);
    node("[data-older]").hidden=result.length<=50;
    node("[data-status]").textContent = !page.length&&!append ? "No activity recorded yet." : "";
  } catch(error) {
    if (request===eventRequest) node("[data-status]").textContent=error.message;
  }
}

function renderReadinessJourney(progress) {
  const section = node("[data-readiness-journey]");
  section.replaceChildren();
  section.hidden = !progress?.ready_at;
  if (section.hidden) return;
  const heading = document.createElement("h3");
  heading.textContent = "100% readiness journey";
  const stages = [
    ["ready_at","Reached 100%"],["watched_at","Watched workshop"],["opened_at","Opened application"],
    ["submitted_at","Submitted application"]
  ];
  const list = document.createElement("ol");
  for (const [field,label] of stages) {
    if (!progress[field] && !(field==="watched_at" && progress.watch_percent>0)) continue;
    const row = document.createElement("li");
    row.textContent = (field==="watched_at" && !progress[field] ? "Workshop viewing" : label) + (field==="watched_at" && Number.isInteger(progress.watch_percent)
      ? " · "+progress.watch_percent+"%" : "") + (progress[field] ? " · "+date(progress[field]) : "");
    list.append(row);
  }
  section.append(heading,list);
}

async function open(id,name) {
  leadId=id; cursor=null;
  node("[data-name]").textContent=name ? name+" · nurture activity" : "Nurture activity";
  node("[data-events]").replaceChildren();
  node("[data-comment]").reset();
  node("[data-comment-status]").textContent="";
  node("[data-membership]").textContent="";
  node("[data-up-next]").textContent="";
  renderReadinessJourney(null);
  node("[data-older]").hidden=true;
  if (!dialog.open) dialog.showModal();
  try {
    const [track, progress, status, readiness] = await Promise.all([
      supabaseClient.from("prephub_leads").select("nurture_track,email,assessment").eq("id",id).maybeSingle(),
      supabaseClient.from("prephub_autopilot_leads").select("legacy_at,next_action_at,next_action_type").eq("lead_id",id).maybeSingle(),
      supabaseClient.from("prephub_autopilot_jobs").select("step_key,due_at").eq("lead_id",id)
        .in("status",["pending","working"]).order("due_at").limit(1).maybeSingle(),
      supabaseClient.rpc("prephub_readiness_funnel",{p_leads:[id]})
    ]);
    if (id!==leadId) return;
    if (!readiness.error) renderReadinessJourney(readiness.data[0]);
    const categories=[tracks[track.data?.nurture_track],progress.data?.legacy_at?tracks["welcome-back"]:null];
    if(track.data?.nurture_track==="prephub") categories.push(tracks["webinar-buildup"]);
    const registered = await supabaseClient.from("webinar_registrations").select("id",{count:"exact",head:true}).eq("lead_id",id);
    if (id!==leadId) return;
    if(registered.count) categories.push(tracks["webinar-registered"]);
    const manyChat=track.data?.assessment?.manychat;
    if(manyChat) {
      categories.push("Instagram (ManyChat)");
      if(manyChat.awaiting_readiness) categories.push("Readiness not scored");
      if(manyChat.live_requested_at&&!registered.count) categories.push("PREPHUB Live registration requested");
      if(manyChat.is_test) categories.push("Test lead");
    }
    node("[data-membership]").textContent=categories.filter(Boolean).join(" · ");
    const due=status.data?.due_at||progress.data?.next_action_at;
    node("[data-up-next]").textContent=due ? "Next step · "+step(status.data?.step_key||progress.data?.next_action_type)+" · "+date(due) : "No next step scheduled";
  } finally {
    if (id===leadId) void events();
  }
}

document.addEventListener("click",event=>{
  const trigger=event.target.closest("[data-nurture-lead]");
  if(trigger?.dataset.nurtureLead) void open(trigger.dataset.nurtureLead,trigger.dataset.nurtureName);
});
dialog.addEventListener("click",async event=>{
  const button=event.target.closest("[data-provider-call]");
  if(!button) return;
  const result=button.nextElementSibling;
  button.disabled=true;
  result.textContent="Loading Helux transcript…";
  const {data,error}=await supabaseClient.functions.invoke("prephub-call-history",{body:{action:"inbound_detail",id:button.dataset.providerCall}});
  if (error||!data?.result) {result.textContent="Helux details could not be loaded.";button.disabled=false;return;}
  const call=data.result;
  result.innerHTML=`<p>${esc([call.outcome,call.duration_seconds!=null?call.duration_seconds+" seconds":null,call.recording_status].filter(Boolean).join(" · "))}</p>${transcript(call.transcript)}`;
  result.querySelector("details")?.setAttribute("open","");
});
node("[data-comment]").addEventListener("submit",async event=>{
  event.preventDefault();
  const form=event.currentTarget;
  const button=form.querySelector("button");
  const status=node("[data-comment-status]");
  const keyword=new FormData(form).get("keyword");
  const id=leadId;
  button.disabled=true;
  try {
    const {error}=await supabaseClient.from("prephub_instagram_comments").insert({lead_id:id,keyword});
    if(id!==leadId) return;
    if(error&&error.code!=="23505") throw error;
    status.textContent=error ? "This keyword is already recorded for the lead." : "Instagram comment recorded.";
    if(!error) {form.reset();void events();}
  } catch {
    status.textContent="The Instagram comment could not be saved.";
  } finally {
    button.disabled=false;
  }
});
node("[data-close]").onclick=()=>dialog.close();
node("[data-older]").onclick=()=>events(true);
panel.querySelector("[data-refresh]").onclick=()=>directory();
panel.querySelector("[data-next]").onclick=()=>directory(true);
for(const select of panel.querySelectorAll("select")) select.addEventListener("change",()=>directory());
document.querySelector('[data-view="marketing"]').addEventListener("click",()=>directory());
