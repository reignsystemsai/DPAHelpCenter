import { renderEngagementTargets } from "./engagement-targets.mjs";
import { initSection, metric, refreshWhileVisible } from "./digital-dashboard.mjs";

const section=document.querySelector("#view-self-audit");
const state=section.querySelector("[data-audit-status]");
const results=section.querySelector("[data-audit-results]");
const metrics=section.querySelector("[data-audit-metrics]");
const format=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",dateStyle:"medium",timeStyle:"short"});
const date=value=>value?format.format(new Date(value))+" ET":"—";
const cell=(row,value)=>{
  const element=row.insertCell();
  element.textContent=value??"—";
};
const summaryFields={
  leads_checked:"Leads checked",moved:"Moved forward",email_sent:"Emails sent",email_delivered:"Emails delivered",
  email_opened:"Emails opened",email_clicked:"Emails clicked",sms_sent:"Texts sent",calls_placed:"Daisy calls placed",
  calls_answered:"Daisy calls answered",instagram_actions:"Instagram actions",needs_doug:"Need Doug",
  no_next_action:"Missing a scheduled step",email_failed:"Email failures",sms_failed:"Text failures",
  call_needs_review:"Call failures needing review",off_window_calls:"Off-window calls",manychat_sync_errors:"ManyChat sync errors",
  audit_dispatch_failures:"Audit sends requiring review"
};

function renderWorkers(snapshot){
  const panel=section.querySelector("[data-workers-report]");
  const status=panel.querySelector("[data-workers-status]");
  const rows=panel.querySelector("tbody");
  rows.replaceChildren();
  status.textContent=snapshot?.rows
    ?"GitHub snapshot · "+date(snapshot.observedAt)
    :snapshot?"GitHub snapshot unavailable for this report.":"Waiting for the next report.";
  for(const worker of snapshot?.rows||[]){
    const row=rows.insertRow();
    cell(row,worker.name);
    for(const name of ["To do","Building","Live","Verified","Blocked"])cell(row,worker.counts[name]);
    const details=row.insertCell();
    for(const card of worker.cards){
      if(!card.stuck&&!card.waitingOnDoug&&!card.deploymentPending&&!["Live","Verified","Blocked"].includes(card.state))continue;
      const line=document.createElement("div");
      const issue=document.createElement("a");
      issue.href="https://github.com/reignsystemsai/DPAHelpCenter/issues/"+Number(card.number);
      issue.textContent="#"+card.number+" "+card.title;
      line.append(issue," · "+card.state);
      if(card.stuck)line.append(" · Stuck "+card.idleMinutes+" min");
      if(card.waitingOnDoug)line.append(" · Waiting on Doug");
      if(card.deploymentPending)line.append(" · Deployment unconfirmed");
      const evidence=[...card.pulls.map(url=>[url,"PR"]),...card.releases.map(url=>[url,"Release"])];
      for(const [url,label] of evidence){
        if(!/^https:\/\/github\.com\/reignsystemsai\/[\w-]+\/(pull|actions\/runs)\/\d+$/i.test(url))continue;
        const link=document.createElement("a");
        link.href=url;
        link.textContent=label;
        line.append(" · ",link);
      }
      details.append(line);
    }
  }
}

let loading=false;
let lastReport;

async function refresh(quiet=false){
  if(!managerSession||loading)return;
  if(quiet&&section.contains(document.activeElement)&&document.activeElement.matches("button,[href]"))return;
  loading=true;
  if(!quiet)state.textContent="Loading the latest audit…";
  try{
    const [report,contacts,half,progress]=await Promise.all([
      supabaseClient.from("prephub_audit_runs").select("mode,ran_at,summary").in("mode",["full","light","summary"]).order("ran_at",{ascending:false}).limit(1).maybeSingle(),
      supabaseClient.from("prephub_audit_leads").select("lead_id,first_name,last_name,track,state,score,section,stall,next_action,next_at,explanation,activity,audited_at,needs_doug").order("needs_doug",{ascending:false}).order("score",{ascending:false}).order("last_name").limit(500),
      supabaseClient.from("prephub_half_hour_reports").select("slot_at,metrics,need_doug,changes,next_push").order("slot_at",{ascending:false}).limit(1).maybeSingle(),
      supabaseClient.from("prephub_build_progress").select("area,item,status,detail,changed_at").order("priority")
    ]);
    if(report.error||contacts.error)throw Error();
    const snapshot=JSON.stringify([report.data,contacts.data,half.data,progress.data]);
    if(quiet&&snapshot===lastReport)return;
    const halfSummary=section.querySelector("[data-half-hour-summary]");
    const halfNext=section.querySelector("[data-half-hour-next]");
    const halfNeeds=section.querySelector("[data-half-hour-needs]");
    const build=section.querySelector("[data-build-progress]");
    const buildChanges=section.querySelector("[data-build-changes]");
    build.replaceChildren();
    for(const p of progress.data||[]){
      const row=build.insertRow();
      for(const value of [p.area,p.item,p.status,p.detail])cell(row,value);
    }
    halfNeeds.replaceChildren();
    renderWorkers(half.data?.metrics?.workers);
    renderEngagementTargets(section.querySelector("[data-engagement-targets]"),half.data?.metrics?.engagement_targets);
    if(half.data){
      const m=half.data.metrics;
      const approvals=section.querySelector("[data-half-hour-approval]");
      if(approvals){
        approvals.replaceChildren();
        for(const item of m.needs_doug_ok||[]){
          const line=document.createElement("li");
          line.textContent=item.item+" · "+item.options;
          approvals.append(line);
        }
      }
      const scheduler=section.querySelector("[data-build-scheduler]");
      if(scheduler)scheduler.textContent=m.build_scheduler||"";
      halfSummary.textContent=date(half.data.slot_at)+" · "+m.email_sent+" emails sent, "+m.email_delivered+" delivered, "+m.opened+" opens, "+
        m.clicked+" clicks, "+m.replies+" replies, "+m.logged_in+" PREPHUB logins, "+m.moved_up+" moved up, "+m.calls+" calls, "+
        m.texts+" texts, "+m.ig_sends+" Instagram sends, "+m.failed+" delivery failures, "+m.applied_fixes+" fixes applied.";
      if(Number.isInteger(m.access_sent)){
        halfSummary.append(" One-tap sign-in batch: "+m.access_sent+" sent, "+m.access_delivered+" delivered, "+m.access_pending+
          " pending. Score-based sequences: "+m.sequence_sent+" sent, "+m.sequence_delivered+" delivered.");
      }
      if(m.meta_delivery?.summary)halfSummary.append(" Meta ad delivery: "+m.meta_delivery.summary);
      let verifiedPanel=section.querySelector("[data-verified-report]");
      if(!verifiedPanel){
        verifiedPanel=document.createElement("details");
        verifiedPanel.dataset.verifiedReport="";
        verifiedPanel.className="digital-section";
        verifiedPanel.dataset.digitalSection="audit-verified";
        initSection(verifiedPanel);
        halfSummary.after(verifiedPanel);
      }
      verifiedPanel.replaceChildren();
      const label=document.createElement("summary");
      label.textContent=m.verification?"Verified build status and background jobs":"Background jobs";
      verifiedPanel.append(label);
      const line=text=>{
        const p=document.createElement("p");
        p.textContent=text;
        verifiedPanel.append(p);
      };
      if(m.verification){
        line(m.verification.totals);
        const list=document.createElement("ol");
        for(const item of m.verification.items||[]){
          const li=document.createElement("li");
          li.textContent=item.item+" · "+item.status+" · "+item.proof;
          list.append(li);
        }
        verifiedPanel.append(list);
        line(m.verification.automatic);
        line(m.verification.manual);
        line(m.verification.render);
      }
      if(m.background_jobs?.length){
        const list=document.createElement("ul");
        for(const job of m.background_jobs){
          const li=document.createElement("li");
          li.textContent=job.jobname+" · "+job.schedule+" UTC · "+(job.active?"enabled":"disabled")+
            " · "+(job.last_run_et||"No run")+" ET · "+(job.result||"No result");
          list.append(li);
        }
        verifiedPanel.append(list);
      }
      verifiedPanel.hidden=!m.verification&&!m.background_jobs?.length;
      let cohortPanel=section.querySelector("[data-cohort-report]");
      if(!cohortPanel){
        cohortPanel=document.createElement("details");
        cohortPanel.dataset.cohortReport="";
        cohortPanel.className="digital-section";
        cohortPanel.dataset.digitalSection="audit-cohort";
        initSection(cohortPanel);
        halfSummary.after(cohortPanel);
      }
      cohortPanel.replaceChildren();
      cohortPanel.hidden=!m.test_cohort?.length;
      if(m.test_cohort?.length){
        const label=document.createElement("summary");
        label.textContent="Test cohort";
        cohortPanel.append(label);
        if(m.test_round){
          const round=document.createElement("p");
          round.textContent="Round "+m.test_round.result+" · "+m.test_round.created+"/8 records · "+m.test_round.welcome_accepted+
            " welcome emails accepted · "+m.test_round.hot_email+" hot emails · "+m.test_round.hot_sms+" hot texts.";
          cohortPanel.append(round);
        }
        const list=document.createElement("ul");
        for(const lead of m.test_cohort){
          const row=document.createElement("li");
          const email=(lead.emails||[]).map(e=>e.template+" "+e.status+(e.open?" · opened":"")+(e.click?" · clicked":"")).join(", ");
          row.textContent=lead.name+" · "+(lead.created
            ?(lead.track||"Track pending")+" "+(lead.score??"—")+"% · "+(email||"No email recorded")+
             " · Sign-in link "+(lead.sign_in_link_sent?"sent":"unconfirmed")+
             " · Next: "+(lead.next_step||"No step scheduled")+(lead.next_at?" at "+date(lead.next_at):"")+
             " · Hot alerts: "+(lead.hot_alerts||0)+(lead.hot_alerts?" to "+lead.hot_email+" / "+lead.hot_phone:"")+
             " · Texts to Doug: "+(lead.texts_to_doug||0)+(lead.failures?.length?" · "+lead.failures.join(", "):"")
            :"No matching intake record");
          list.append(row);
        }
        cohortPanel.append(list);
      }
      let buildersPanel=section.querySelector("[data-builders-report]");
      if(!buildersPanel){
        buildersPanel=document.createElement("details");
        buildersPanel.dataset.buildersReport="";
        buildersPanel.className="digital-section";
        buildersPanel.dataset.digitalSection="audit-builders";
        initSection(buildersPanel);
        halfSummary.after(buildersPanel);
      }
      buildersPanel.replaceChildren();
      buildersPanel.hidden=!m.builders?.length;
      if(m.builders?.length){
        const title=document.createElement("summary");
        title.textContent="Builders";
        const list=document.createElement("ul");
        for(const builder of m.builders){
          const row=document.createElement("li");
          row.textContent=builder.title+" · "+builder.state+" · "+builder.proof;
          list.append(row);
        }
        buildersPanel.append(title,list);
      }
      halfNext.textContent=half.data.next_push?"Pushing next: "+half.data.next_push:"No upcoming build item recorded.";
      buildChanges.textContent=half.data.changes.length
        ?"Since last report: "+half.data.changes.map(change=>change.item+" ("+change.status+")").join(" · ")
        :"No build status changes since the previous report.";
      for(const lead of half.data.need_doug||[]){
        const li=document.createElement("li");
        li.textContent=lead.name+" · "+lead.score+"% · "+lead.stall+" ";
        if(/^\+1\d{10}$/.test(lead.phone||"")){
          const tap=document.createElement("a");
          tap.href="tel:"+lead.phone;
          tap.textContent=lead.phone;
          li.append(tap);
        }
        halfNeeds.append(li);
      }
    }else halfSummary.textContent="The first 30-minute report is scheduled for 4:30 p.m. Eastern, December 4.";
    if(!report.data){state.textContent="The first audit has not completed.";lastReport=snapshot;return;}
    state.textContent="Audit ran "+date(report.data.ran_at)+". Outreach totals cover the last 24 hours.";
    const issues=section.querySelector("[data-audit-issues]");
    issues.replaceChildren();
    for(const entry of report.data.summary.failures||[]){
      const item=document.createElement("li");
      item.textContent=entry.channel+" · "+entry.purpose+" · "+entry.detail;
      issues.append(item);
    }
    if(!issues.children.length){const item=document.createElement("li");item.textContent="No audit delivery failures requiring review.";issues.append(item);}
    if(!metrics.children.length) for(const [field,label] of Object.entries(summaryFields)){
      const term=document.createElement("dt");
      term.textContent=label;
      const value=document.createElement("dd");
      value.dataset.digitalValue="";
      value.dataset.auditField=field;
      metrics.append(term,value);
    }
    for(const value of metrics.querySelectorAll("[data-audit-field]"))metric(value,report.data.summary[value.dataset.auditField]??"Unavailable");
    results.replaceChildren();
    const latest=contacts.data.filter(lead=>new Date(lead.audited_at).getTime()===new Date(report.data.ran_at).getTime());
    for(const lead of latest){
      const row=results.insertRow();
      cell(row,[lead.first_name,lead.last_name].filter(Boolean).join(" "));
      const readiness=row.insertCell();
      const score=document.createElement("span");
      score.dataset.digitalValue="";
      readiness.append(lead.track.toUpperCase()+" · ",score);
      metric(score,lead.score==null?"—":lead.score+"%");
      readiness.append((lead.activity?.login_or_claim_at||lead.activity?.last_prephub_visit_at?"":" at intake, not started")+(lead.state?" · "+lead.state:""));
      cell(row,lead.stall);
      cell(row,lead.next_action);
      cell(row,date(lead.next_at));
      cell(row,lead.explanation);
      if(lead.needs_doug&&lead.score===100){
        const actions=row.cells[row.cells.length-1];
        for(const method of ["phone","in_person"]){
          const button=document.createElement("button");
          button.type="button";
          button.className="secondary";
          button.textContent=method==="phone"?"Spoke by phone":"Met in person";
          button.addEventListener("click",async()=>{
            if(!window.confirm("Confirm Doug spoke with this lead "+(method==="phone"?"by phone":"in person")+"?"))return;
            button.disabled=true;
            const {error}=await supabaseClient.rpc("prephub_confirm_doug_contact",{p_lead:lead.lead_id,p_method:method});
            if(error){button.disabled=false;state.textContent="Could not confirm the conversation.";return;}
            state.textContent="Conversation confirmed. The next audit will update Need Doug.";
            for(const other of actions.querySelectorAll("button"))other.disabled=true;
          });
          actions.append(button);
        }
      }
    }
    lastReport=snapshot;
  }catch{
    state.textContent="Could not load Self-Audit. Refresh to try again.";
  }finally{
    loading=false;
  }
}
document.querySelector('[data-view="self-audit"]').addEventListener("click",()=>refresh());
section.querySelector("[data-audit-refresh]").addEventListener("click",()=>refresh());

refreshWhileVisible(section,()=>refresh(true));

if(section.classList.contains("active"))void refresh(true);
