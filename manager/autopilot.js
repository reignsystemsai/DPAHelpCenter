import {readyJourneySms} from "./dpa-state-offer.mjs";
import {renderDpaAccessEmail,renderDpaAuditEmail} from "./dpa-email-brand.mjs";
import {preparationEmailHtml} from "./prephub-plan-email.mjs";
import {renderDpaReadinessEmail,DPA_READINESS_STAGES} from "./dpa-readiness-templates.mjs";
import {renderSmsStep,smsSteps,smsLinks} from "./prephub-sms-plan.mjs";
import { nextPrepHubWebinar, webinarLabel, webinarReminders, webinarCallNote } from "./prephub-webinar-schedule.mjs?v=2";
import { templates, templateKey, nurtureLeadContext, REEL_01_LABEL, REEL_01_URL, renderNurtureEmail } from "./nurture-templates.mjs?v=8";

const controls = document.querySelector("#prephubAutopilot");
const map = document.querySelector("#prephubNurtureMap");
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
function emailPreviewImage(html) {
  const content=new DOMParser().parseFromString(html,"text/html").body;
  const markup=new XMLSerializer().serializeToString(content);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="620" height="560" viewBox="0 0 620 560"><rect width="100%" height="100%" fill="white"/><foreignObject width="620" height="560">${markup}</foreignObject></svg>`;
  return "data:image/svg+xml;charset=UTF-8,"+encodeURIComponent(svg);
}
const nowLabel = value => value ? new Date(value).toLocaleString() : "—";
const readinessStepKeys={"ready":"ready","watched":"workshop_watched","unwatched":"workshop_unwatched_24h","day2":"application_open_2d","day5":"application_open_5d","submitted":"application_submitted"};
const readinessText={"watched":"You watched it. Start your application.","unwatched":"👀 Workshop + Reel 03: Comment STARTED.","day2":"⏰ 2 days: Resume your application.","day5":"⏰ Day 5: Resume or comment STARTED.","submitted":"🏡 Application received. Doug will reach out about next steps."};
const readinessTiming={"ready":"On entering 100% readiness","watched":"After recorded workshop playback","unwatched":"24 hours without watching","day2":"Two days after opening an unfinished application","day5":"Five days after opening an unfinished application","submitted":"When the application is submitted"};
const lanes = [
  ["PREPHUB · New lead", "new", [
    ["welcome","Email",`Immediately · PREPHUB webinar, login, ${REEL_01_LABEL}`],["welcome-sms","Text","Immediately · Webinar link, SMS consent and release required"],
    ["welcome-call","Daisy call","Next permitted local window · Daisy · Orientation guidance · voicemail"],
    ["watch-no-login","Daisy call","Within 24 hours of 50% watched without a login · Daisy · Orientation guidance"],
    ["day-2","Email","Day 2 · Only if the webinar hasn’t been watched"],["day-3","Daisy call","Day 3 · Different time of day · Daisy · Orientation guidance"],
    ["day-5","Email","Day 5 · How to use PREPHUB"],["day-10","Daisy call","Day 10 · Final voicemail of the early sequence · Daisy · Orientation guidance"],
    ["day-14","Email","Day 14 · PREPHUB webinar"],["day-21","Email","Day 21 · How to use PREPHUB"],["day-30","Email","Day 30 · Pinned PREPHUB Reel"],
    ["monthly","Email","Monthly · Video check-in"],["month-call","Daisy call","Monthly · Up to 6 months · Daisy · Orientation guidance"],
    ["welcome-back","Email",`Existing lead · Welcome-back webinar, ${REEL_01_LABEL}`],["legacy-call","Daisy call","Existing lead · Two days after welcome-back email · Daisy · Orientation guidance"]
  ]],
  ["PREPHUB · Intake and account access", "new", [
    ["plan-preview","Email","Intake · Personal readiness score and preparation plan"],
    ["sign-in-preview","Email","Requested PREPHUB sign-in link"],
    ["app-access-preview","Email","Requested application access"],
    ["app-code-preview","Email","Requested application code"],
    ["workbook-code-preview","Email","Requested workbook code"],
    ["consent-preview","Email","Optional written call preference"],
    ["next-step-preview","Email","Timed email-only follow-up"]
  ]],
  ["PREPHUB · Engaged", "engaged", [
    ["engaged","Email","After login · Next section video"],["completed","Email","After finishing a section · Updated score, next video and PREPHUB on Instagram"],
    ["almost-ready","Email","At 75% · What happens at 100%"],["stalled-7","Daisy call","After 7 inactive days · Daisy · Section guidance"],
    ["stalled-14","Daisy call","After 14 inactive days · Daisy · Progress guidance"],["doug-credit","Task","Same day · Credit repair plan request"]
  ]],
  ["PREPHUB · Monthly live webinar", "engaged", webinarReminders.flatMap(reminder=>[
    ["webinar-live-"+reminder.key,"Email",reminder.label+" · PREPHUB track only"],
    ["webinar-live-"+reminder.key+"-sms","Text",reminder.label+" · PREPHUB track, separate SMS opt-in and release required"]
  ])],
  ["DPA · 100% readiness journey","ready",Object.keys(readinessTiming).flatMap(key=>[
    [key==="ready"?"dpa-welcome":"dpa-journey-preview-"+key,"Email",readinessTiming[key]],
    ["journey-sms:"+key,"Text",readinessTiming[key]+" · SMS opt-in, hours and contact limits apply"]
  ])]
];
const stageLabels={new:"PREPHUB · New lead",engaged:"PREPHUB · Engaged",ready:"DPA · 100% Ready",applied:"DPA · Application started",callback:"Requested callbacks",live:"PREPHUB Live"};
for(const [key,stage,timing] of smsSteps){
  if(["ready","applied"].includes(stage))continue;
  const lane=lanes.find(row=>row[0]===stageLabels[stage]);
  if(lane)lane[2].push(["sms:"+key,"Text",timing]);
  else lanes.push([stageLabels[stage],stage,[["sms:"+key,"Text",timing]]]);
}
for(const lane of lanes)lane[2]=lane[2].filter(([key,channel])=>channel!=="Text"||(key.startsWith("sms:")||key.startsWith("journey-sms:")));

async function data(query) {
  const result=await query;
  if(result.error) throw Error(result.error.message);
  return result.data;
}

const previewProfiles = {
  FL:{first_name:"Alex",nurture_state:"FL",current_readiness_score:42,next_section:"credit"},
  GA:{first_name:"Jordan",nurture_state:"GA",current_readiness_score:86,next_section:"savings"},
  neutral:{first_name:"Sam",nurture_state:null,current_readiness_score:63,next_section:"documents"}
};
const stateNames = {FL:"Florida",GA:"Georgia",neutral:"Unknown"};
let previewProfile = "FL";
let refreshing=false;
async function refresh() {
  if(refreshing||!managerSession) return;
  refreshing=true;
  try {
    const [settings, videos, savedCopy, webinars, jobs, progress, publisher, mailEvents, videoEvents, sms, dpaEvents ] = await Promise.all([
      data(supabaseClient.from("prephub_autopilot_settings").select("*").single()),
      data(supabaseClient.from("prephub_autopilot_videos").select("*")),
      data(supabaseClient.from("prephub_autopilot_copy").select("*")),
      data(supabaseClient.from("webinars").select("id,title,settings,status").eq("status","active")),
      data(supabaseClient.from("prephub_autopilot_jobs").select("step_key,lead_id,channel,status,due_at,detail,provider_id,video_slot").order("due_at",{ascending:false}).limit(1000)),
      data(supabaseClient.from("prephub_autopilot_leads").select("lead_id,stage,next_action_at,next_action_type,last_call_outcome,transfer_count,videos_watched,prephub_leads(first_name,last_name,nurture_state,nurture_track)").order("next_action_at").limit(150)),
      data(supabaseClient.from("prephub_publisher_settings").select("business_name,mailing_address,nmls").eq("id",true).single()),
      data(supabaseClient.from("lead_communications").select("provider_message_id,status,metadata").eq("channel","email").eq("provider","resend").like("template_key","prephub_autopilot_%").limit(1000)),
      data(supabaseClient.from("prephub_autopilot_video_links").select("lead_id,slot,clicked_at,half_at").limit(1000)),
      data(supabaseClient.rpc("prephub_sms_manager_summary")),
      data(supabaseClient.from("lead_communications").select("lead_id,template_key,channel,status,metadata")
        .or("template_key.like.prephub_dpa_journey_%,template_key.eq.prephub_intake_dpa_welcome").limit(1000))
    ]);
    const mailByProvider = new Map(mailEvents.map(row=>[row.provider_message_id,row]));
    const videoByLead = new Map(videoEvents.map(row=>[row.lead_id+"/"+row.slot,row]));
    const watchedByLead = new Map(progress.map(row=>[row.lead_id,row.videos_watched||[]]));
    const records = Object.fromEntries(savedCopy.map(row=>[row.step_key,row]));
    const status = document.createElement("p");
    status.setAttribute("role","status");
    function run(fn) {
      return async event => {
        event.preventDefault();
        const form = event.currentTarget;
        form.querySelectorAll("input,button,select").forEach(input=>input.disabled=true);
        status.textContent="Saving…";
        try { await fn(event,form); refreshing=false; await refresh(); }
        catch(error) { status.textContent=error.message; form.querySelectorAll("input,button,select").forEach(input=>input.disabled=false); }
      };
    }
    async function updateSettings(fields) {
      const changed=await data(supabaseClient.from("prephub_autopilot_settings").update(fields).eq("id",true).select("id"));
      if(!changed.length) throw Error("Only a Manager owner can change Autopilot settings.");
    }
    controls.innerHTML=`<div class="panel-head"><div><h3>PREPHUB Autopilot</h3><small>${settings.paused?"Paused":settings.enabled?"On":"Off"} · Last check ${esc(nowLabel(settings.last_heartbeat_at))}</small></div>
      <form id="autopilotSwitch"><button class="secondary" type="submit" ${settings.production_released||settings.pilot_lead_id?"":"disabled"}>Turn ${settings.enabled?"off":"on"}</button></form>
      <form id="autopilotPause"><button class="primary" style="background:#b21e2e;color:#fff" type="submit">${settings.paused?"Clear outreach pause":"Pause all outreach"}</button></form></div>
      <div style="padding:0 20px 18px">
      <p>Calls ${settings.calls_released?"released":"gated"} · SMS ${sms.enabled?"released":"paused for review"} · ${settings.production_released?"Production released":settings.pilot_lead_id?"Test lead only":"Production activation pending"}</p>
      <form id="autopilotWebinars"><label>DPA webinar <select name="webinar"><option value="">Choose an active on-demand webinar</option>${webinars.filter(row=>row.settings?.playback==="instant").map(row=>`<option value="${esc(row.id)}" ${row.id===settings.dpa_webinar?"selected":""}>${esc(row.title)}</option>`).join("")}</select></label> <button class="secondary">Save</button></form>
      <details><summary>Video Library</summary><p>Upload one MP4 per slot. Empty slots use the introductory PREPHUB webinar in email.</p>
      <p><a href="${esc(REEL_01_URL)}" target="_blank" rel="noopener">${esc(REEL_01_LABEL)}</a> · Instagram Reel</p>
      <div style="display:grid;gap:10px">${videos.map(row=>`<form data-video="${esc(row.slot)}"><label><strong>${esc(row.title)}</strong> <small>${row.object_path?"Uploaded":"Uses introductory webinar"}</small> <input type="file" accept="video/mp4" name="video" required></label> <button class="secondary">Upload</button></form>`).join("")}</div></details>
      <details><summary>Next steps and requests</summary><div style="overflow:auto"><table><thead><tr><th>Lead</th><th>State</th><th>Email track</th><th>Stage</th><th>Next step</th><th>Last call</th><th>Transfers</th></tr></thead><tbody>${progress.map(row=>`<tr><td>${esc([row.prephub_leads?.first_name,row.prephub_leads?.last_name].filter(Boolean).join(" "))}</td><td>${stateNames[row.prephub_leads?.nurture_state]||stateNames.neutral}</td><td>${row.prephub_leads?.nurture_track==="dpa"?"DPA":"PREPHUB"}</td><td>${esc(row.stage)}</td><td>${esc(row.next_action_type||"")} ${esc(nowLabel(row.next_action_at))}</td><td>${esc(row.last_call_outcome||"—")}</td><td>${row.transfer_count}</td></tr>`).join("")}</tbody></table></div>
      <ul>${jobs.filter(job=>job.channel==="task"&&job.status==="blocked").map(job=>`<li>${esc(job.detail)} · ${esc(nowLabel(job.due_at))}</li>`).join("")}</ul></details></div>`;
    controls.append(status);
    controls.querySelector("#autopilotSwitch").onsubmit=run(()=>updateSettings({enabled:!settings.enabled}));
    controls.querySelector("#autopilotPause").onsubmit=run(()=>updateSettings({paused:!settings.paused}));
    controls.querySelector("#autopilotWebinars").onsubmit=run((event,form)=>updateSettings({dpa_webinar:form.elements.webinar.value||null}));
    controls.querySelectorAll("[data-video]").forEach(form=>{
      form.onsubmit=async event=>{
        event.preventDefault();
        const file=form.elements.video.files[0];
        if(!file||file.type!=="video/mp4") {status.textContent="Choose an MP4 file.";return;}
        const button=form.querySelector("button");
        button.disabled=true;
        try {
          const slot=form.dataset.video;
          const path=slot+"/"+crypto.randomUUID()+".mp4";
          await data(supabaseClient.storage.from("prephub-nurture-videos").upload(path,file,{contentType:"video/mp4",upsert:false}));
          const changed=await data(supabaseClient.from("prephub_autopilot_videos").update({object_path:path,updated_at:new Date().toISOString()}).eq("slot",slot).select("slot"));
          if(!changed.length) throw Error("Only a Manager owner can update the Video Library.");
          await refresh();
        }catch(error){status.textContent=error.message;button.disabled=false;}
      };
    });
    const nextWebinar=nextPrepHubWebinar();
    const matching = (job,key,channel) => {
      if(job.channel!==({Email:"email",Text:"sms","Daisy call":"call",Task:"task"})[channel])return false;
      return templateKey(job.step_key)===key.replace(/-sms$/,"")||job.step_key===key||job.step_key.startsWith(key+"-")&&!templates[key];
    };
    const readinessPreview = key => key==="dpa-welcome"?"ready":key.startsWith("dpa-journey-preview-")?key.slice(20):"";
    const journeyOrNurture = (key,stage) => readinessPreview(key)?renderDpaReadinessEmail(readinessPreview(key),{
      firstName:previewProfiles[previewProfile].first_name,state:previewProfiles[previewProfile].nurture_state,
      workshopUrl:"https://www.dpahelpcenter.com/webinar/0016b202-fa65-4d48-ba26-7dbbc2344bde",
      applicationUrl:"https://www.dpahelpcenter.com/application/",
      business:publisher.business_name,address:publisher.mailing_address,nmls:publisher.nmls,unsubscribeUrl:"https://www.dpahelpcenter.com/"
    }):renderNurtureEmail(key,{
      ...nurtureLeadContext(previewProfiles[previewProfile]),stage,
      video:key.startsWith("webinar-live-")?"https://www.dpahelpcenter.com/webinar/live/":
        ["ready","applied"].includes(stage)?"":"https://www.dpahelpcenter.com/prephub/video.html",
      login:"https://www.dpahelpcenter.com/prephub/",
      webinarDate:webinarLabel(nextWebinar),
      business:publisher.business_name,address:publisher.mailing_address,nmls:publisher.nmls,unsubscribe:"https://www.dpahelpcenter.com/"
    },records[key]);
    const preview = (key,stage) => {
      const sample = previewProfiles[previewProfile];
      const firstName = sample.first_name;
      const details = {
        business:publisher.business_name,address:publisher.mailing_address,nmls:publisher.nmls,
        unsubscribeUrl:"https://www.dpahelpcenter.com/",
      };
      const accessUrl = "https://www.dpahelpcenter.com/prephub/";
      const applicationUrl = "https://www.dpahelpcenter.com/application/";
      if(key==="plan-preview") return {subject:"Your PREPHUB plan",html:preparationEmailHtml(
        firstName,sample.current_readiness_score,["credit","taxes"],accessUrl,{...details,state:sample.nurture_state})};
      const accessKind = {"sign-in-preview":"prephub","app-access-preview":"application",
        "app-code-preview":"application-code","workbook-code-preview":"workbook-code"}[key];
      if(accessKind) return {subject:"Secure access",html:renderDpaAccessEmail(accessKind,{
        ...details,firstName,accessUrl:accessKind==="application"?applicationUrl:accessUrl,code:"123456"
      })};
      if(key==="consent-preview"||key==="next-step-preview") {
        const consent=key==="consent-preview";
        const subject=consent?"Would you like Daisy to call you?":"Your next step in PREPHUB";
        return {subject,html:renderDpaAuditEmail(consent?"consent":"next_step",{
          ...details,firstName,subject,contactUrl:accessUrl,preparationUrl:accessUrl,applicationUrl,
          message:"Open PREPHUB to see your current plan and where to start."
        })};
      }
      return journeyOrNurture(key,stage);
    };
    map.innerHTML=`<div class="panel-head"><div><h3>Nurture Map</h3><small>Next live PREPHUB webinar · ${esc(webinarLabel(nextWebinar))}</small></div><label>Preview as <select id="nurtureVariant" aria-label="Preview as">
      ${Object.entries(stateNames).map(([value,label])=>`<option value="${value}" ${value===previewProfile?"selected":""}>${label}</option>`).join("")}
      </select></label><button type="button" class="secondary" id="nurtureRefresh">Refresh</button></div>
      <details style="margin:12px 18px"><summary>Instagram SMS opt-in setup</summary>
      <p>After the lead provides their phone number, show “Want text updates from Doug’s team? Tap YES.” Explain that texts are optional, message frequency varies, message and data rates may apply, and they can reply STOP to opt out or HELP for help.</p>
      <p>On the YES branch only, post the existing lead fields with <code>prephub_sms_opt_in: true</code>, <code>prephub_sms_disclosure: "2026-12-03-ig-sms"</code>, and <code>prephub_sms_selected_at</code> set to the actual tap timestamp in ISO format.</p></details>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;padding:18px">
      ${lanes.map(([title,stage,steps])=>`<section><h4>${esc(title)}</h4>${steps.map(([key,channel,timing])=>{
        const relevant=jobs.filter(job=>matching(job,key,channel));
        const textKey=key.slice(4),stat=sms.steps?.[textKey]||{};
        const profile=previewProfiles[previewProfile];
        const readinessKey=key.startsWith("journey-sms:")?key.slice(12):readinessPreview(key);
        const journeyEvents=readinessKey?dpaEvents.filter(e=>{
          const step=e.template_key==="prephub_intake_dpa_welcome"?"ready":e.metadata?.journey_step;
          return step===readinessStepKeys[readinessKey]&&e.channel===(channel==="Text"?"sms":"email");
        }):[];
        const smsPreview=key==="journey-sms:ready"?readyJourneySms(profile.nurture_state,"[Your personal link]"):
          key.startsWith("journey-sms:")?
          "DPA Help Center: "+readinessText[readinessKey]+(readinessKey==="submitted"?"":" [Your personal link]")+" Reply STOP to opt out.":
          channel==="Text"?renderSmsStep(textKey,{
          first_name:profile.first_name,score:profile.current_readiness_score,section:profile.next_section,
          day_time:"tomorrow at 2 p.m. ET",date:new Date(nextWebinar).toLocaleDateString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric"}),
          live_link:smsLinks.registration,replay_link:"https://www.dpahelpcenter.com/webinar/"
        }):"";
        const journeySent=journeyEvents.filter(e=>["sent","delivered","opened","clicked"].includes(e.status)).length;
        const smsStats=readinessKey?`${journeySent} sent · ${journeyEvents.filter(e=>e.status==="delivered").length} delivered`:
          `${stat.sent||0} sent · ${stat.replied||0} replied · ${stat.opted_out||0} opted out`;
        const sent=relevant.filter(job=>job.status==="sent").length;
        const submitted=relevant.filter(job=>job.status==="submitted").length;
        const delivered=relevant.filter(job=>["delivered","opened","clicked"].includes(mailByProvider.get(job.provider_id)?.status)).length;
        const opened=relevant.filter(job=>{
          const event=mailByProvider.get(job.provider_id);
          return event?.status==="opened"||(event?.metadata?.resend_open_seen===true||event?.metadata?.prephub_open_seen===true);
        }).length;
        const clicked=relevant.filter(job=>mailByProvider.get(job.provider_id)?.status==="clicked"||videoByLead.get(job.lead_id+"/"+job.video_slot)?.clicked_at).length;
        const watched=relevant.filter(job=>videoByLead.get(job.lead_id+"/"+job.video_slot)?.half_at||watchedByLead.get(job.lead_id)?.includes(job.video_slot)).length;
        const mail=channel==="Email"?preview(key,stage):null;
        const journeyEmailStats=readinessKey?`${journeySent} sent · ${journeyEvents.filter(e=>["delivered","opened","clicked"].includes(e.status)).length} delivered · ${journeyEvents.filter(e=>e.status==="opened"||e.metadata?.prephub_open_seen).length} opened · ${journeyEvents.filter(e=>e.status==="clicked"||e.metadata?.prephub_click_seen).length} clicked`:null;
        return `<article style="margin:12px 0;padding:12px;border:1px solid #d7deed;border-radius:6px">
          <b>${esc(mail?.subject||channel)}</b><p>${esc(timing)}</p>${channel==="Text"?`<p>${esc(smsPreview)}</p>`:""}
          ${mail?`<button type="button" data-preview="${esc(key)}" data-stage="${esc(stage)}" class="secondary"
            style="display:block;width:100%;padding:0;overflow:hidden" aria-label="Preview ${esc(mail.subject)}">
            <img alt="" src="${esc(emailPreviewImage(mail.html))}" loading="lazy" style="display:block;width:100%;height:132px;object-fit:cover;object-position:top">
            <span style="display:block;padding:6px">${readinessPreview(key)||!templates[key]?"Preview":"Preview and edit"}</span></button>`:""}
          ${channel==="Daisy call"&&["new","engaged"].includes(stage)?`<p><small>${esc(webinarCallNote(nextWebinar))}</small></p>`:""}
          <small>${channel==="Email"?(journeyEmailStats||`${sent} sent · ${delivered} delivered · ${opened} opened · ${clicked} clicked · ${watched} watched`):channel==="Daisy call"?`${submitted} submitted`:channel==="Text"?smsStats:`${sent} sent`}${channel==="Text"?"":` · ${relevant.length} queued or recorded`}</small></article>`;
      }).join("")}</section>`).join("")}</div><dialog id="nurtureEdit"></dialog>`;
    map.querySelector("#nurtureRefresh").onclick=refresh;
    map.querySelector("#nurtureVariant").onchange=async event=>{
      previewProfile=event.currentTarget.value;
      await refresh();
      map.querySelector("#nurtureVariant")?.focus();
    };
    const dialog=map.querySelector("dialog");
    map.querySelectorAll("[data-preview]").forEach(button=>button.onclick=()=>{
      const {preview:key,stage}=button.dataset;
      const mail=preview(key,stage);
      if(readinessPreview(key)||!templates[key]){
        dialog.innerHTML=`<div style="width:min(660px,80vw)"><form method="dialog"><button type="submit">Close</button></form>
          <iframe title="DPA Help Center email preview" sandbox srcdoc="${esc(mail.html)}" style="width:100%;height:430px"></iframe></div>`;
        dialog.showModal();
        return;
      }
      const defaults=templates[key];
      dialog.innerHTML=`<div style="width:min(660px,80vw)"><form method="dialog"><button type="submit">Close</button></form>
      <h3>${esc(mail.subject)}</h3><p>${esc(mail.preheader)}</p><iframe title="Full email preview" sandbox srcdoc="${esc(mail.html)}" style="width:100%;height:330px;border:1px solid #d7deed"></iframe>
      <form id="nurtureCopy"><label>Subject <input name="subject" required maxlength="150" value="${esc(records[key]?.subject||defaults[0])}"></label>
      <label>Preheader <input name="preheader" required maxlength="240" value="${esc(records[key]?.preheader||defaults[1])}"></label>
      <label style="display:block">Body <textarea name="body" required maxlength="4000" rows="5" style="width:100%">${esc(records[key]?.body||defaults[2])}</textarea></label>
      <button type="submit" class="primary">Save copy</button><p role="status"></p></form></div>`;
      dialog.querySelector("#nurtureCopy").onsubmit=async event=>{
        event.preventDefault();
        const form=event.currentTarget;
        try {
          await data(supabaseClient.from("prephub_autopilot_copy").upsert({step_key:key,...Object.fromEntries(new FormData(form))}));
          dialog.close();await refresh();
        }catch(error){form.querySelector("[role=status]").textContent=error.message;}
      };
      dialog.showModal();
    });
  } catch(error) {
    controls.textContent="Could not load PREPHUB Autopilot. "+error.message;
    map.textContent="Could not load the Nurture Map.";
  } finally { refreshing=false; }
}
window.addEventListener("prephub-manager-authenticated",refresh);
refresh();
