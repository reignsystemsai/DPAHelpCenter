import { spaceText } from "../../../manager/text-spacing.mjs";
import {ownerReadyAlert,suppressOwnerLeadAlert} from "../_shared/prephub-owner-ready-alert.mjs";
import {resolveDpaOfferState} from "../../../manager/dpa-state-offer.mjs";
import {renderDpaAuditEmail} from "../../../manager/dpa-email-brand.mjs";
import {renderDatedPrepHubReminder} from "../../../manager/prephub-dated-reminder.mjs";
import {renderPrepHubDotThanks} from "../../../manager/prephub-dot-thanks.mjs";
import {nextPrepHubWebinar} from "../../../manager/prephub-webinar-schedule.mjs";
import {monthlyInvite,MONTHLY_SITE} from "../_shared/prephub-monthly-live.ts";
import {dpaEmailPublisher,dpaUnsubscribeHeaders} from "../_shared/dpa-email-publisher.ts";
import {outboundSmsRecipient,TEST_PHONE,SMS_SENDER_PHONE} from "../prephub-sms/policy.mjs";
import {loadWorkerScorecard,workerScorecardText} from "../_shared/prephub-workers.mjs";
import {creditEmail,creditFollowUp,creditHandoff,creditTemplate} from "../_shared/prephub-credit-delivery.mjs";
import {makeJourneyEmail} from "../_shared/dpa-journey.ts";
import {emailActivity} from "../_shared/prephub-email-activity.ts";
import {prephubEntry} from "../_shared/prephub-entry.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";

const base=Deno.env.get("SUPABASE_URL")!;
const db=createClient(base,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const ownerEmail="drtglobal@gmail.com";
const reportEmail="drtglobal@gmail.com";
const ownerPhone=TEST_PHONE;
const manager="https://www.dpahelpcenter.com/manager/";
const cors={"Cache-Control":"no-store","Access-Control-Allow-Origin":"https://www.dpahelpcenter.com",
  "Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:cors});

function checked<T>(result:{data:T;error:unknown}):T{
  if(result.error)throw Error("PREPHUB audit storage operation failed");
  return result.data;
}

function same(left:string,right:string){
  let diff=left.length^right.length;
  for(let i=0;i<Math.max(left.length,right.length);i++)
    diff|=(left.charCodeAt(i)||0)^(right.charCodeAt(i)||0);
  return diff===0;
}

async function ownerDelivery(job:any){
  const halfHour=String(job.event_key||"").startsWith("half-hour:");
  let reportContent=job.content;
  if(halfHour&&job.channel==="email"&&job.purpose==="summary"){
    const workers=await loadWorkerScorecard(Deno.env.get("PREPHUB_GITHUB_READ_TOKEN"))
      .catch(()=>({observedAt:new Date().toISOString(),rows:null}));
    reportContent=checked(await db.rpc("prephub_attach_worker_scorecard",{
      p_job:job.id,p_snapshot:workers,p_email_section:workerScorecardText(workers),
    }));
  }
  let readyAlert:ReturnType<typeof ownerReadyAlert>|undefined;
  if(job.lead_id){
    const lead=checked(await db.from("prephub_leads")
      .select("lead_id,first_name,last_name,email,phone,nurture_state,assessment,current_readiness_score").eq("id",job.lead_id).maybeSingle());
    if(!lead||suppressOwnerLeadAlert(lead,ownerPhone))return null;
    if(job.purpose==="ready"&&(String(job.event_key).startsWith("ready:")||lead.current_readiness_score===100)){
      const [click,started,draft]=await Promise.all([
        db.from("prephub_autopilot_video_links").select("id").eq("lead_id",job.lead_id)
          .eq("slot","dpa_webinar").not("clicked_at","is",null).limit(1).maybeSingle().then(checked),
        db.from("prephub_application_starts").select("id").eq("lead_id",job.lead_id)
          .limit(1).maybeSingle().then(checked),
        db.from("prephub_application_audit").select("lead_id").eq("lead_id",job.lead_id)
          .eq("event","created").limit(1).maybeSingle().then(checked),
      ]);
      readyAlert=ownerReadyAlert(lead,{workshopClicked:Boolean(click),applicationStarted:Boolean(started||draft)});
    }
  }
  const content=readyAlert?.text ?? (reportContent+(halfHour?"\n\n"+manager+"?view=self-audit":" "+manager));
  if(job.channel==="email"){
    const key=Deno.env.get("RESEND_API_KEY");
    if(!key)throw Error("Resend credentials unavailable");
    const response=await fetch("https://api.resend.com/emails",{method:"POST",
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"prephub-audit/"+job.id},
      body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
        to:[halfHour?reportEmail:ownerEmail],subject:readyAlert?.subject??job.subject,text:content,...(readyAlert?{html:readyAlert.html}:{})}),signal:AbortSignal.timeout(8500)});
    if(!response.ok)throw Error("Resend rejected the alert ("+response.status+")");
    const result=await response.json();
    if(!result.id)throw Error("Resend receipt missing");
    return String(result.id);
  }

  if(!outboundSmsRecipient(ownerPhone)||!checked(await db.rpc("prephub_audit_owner_sms_allowed")))return null;
  const cfg=checked(await db.rpc("prephub_sms_config"));
  const account=cfg.account?.trim()||Deno.env.get("TWILIO_ACCOUNT_SID")?.trim();
  const service=Deno.env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim()||cfg.service;
  const token=Deno.env.get("TWILIO_AUTH_TOKEN")?.trim();
  if(!/^AC[0-9a-f]{32}$/i.test(account||"")||!/^MG[0-9a-f]{32}$/i.test(service||"")||!token)
    throw Error("Twilio messaging configuration unavailable");
  const response=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+account+"/Messages.json",{method:"POST",
    headers:{Authorization:"Basic "+btoa(account+":"+token)},
    body:new URLSearchParams({To:ownerPhone,From:SMS_SENDER_PHONE,MessagingServiceSid:service,
      Body:spaceText("DPA Help Center: "+(readyAlert?.sms??content.slice(0,halfHour?580:270))+" Reply STOP to opt out.")}),
    signal:AbortSignal.timeout(8500)});
  const result=await response.json();
  if(!response.ok||!/^SM[0-9a-f]{32}$/i.test(result.sid||""))
    throw Error("Twilio rejected the alert ("+response.status+(Number.isInteger(result.code)?"/"+result.code:"")+")");
  if(result.to!==ownerPhone||result.from!==SMS_SENDER_PHONE)throw Error("Twilio returned an unexpected owner SMS source or destination");
  return String(result.sid);
}

const validToken=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const escape=(value:unknown)=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));

async function sendDpaJourney(job:any) {
  const step=String(job.event_key).split(":")[1];
  const params={p_lead:job.lead_id,p_step:step,p_channel:"email",p_sms_job:null};
  const stage=checked(await db.rpc("prephub_dpa_journey_job",params));
  if(!stage?.eligible)return null;
  const lead=checked(await db.from("prephub_autopilot_snapshot").select("email,assessment,nurture_state,zip,phone").eq("id",job.lead_id).single());
  const email=lead.email.trim().toLowerCase();
  const ownerException=checked(await db.rpc("prephub_owner_cohort_journey_cap_exempt",{
    p_lead:job.lead_id,p_channel:"email",p_job:job.id
  }));
  const publisher=await dpaEmailPublisher(db,email);
  const tracking=await emailActivity(db,job.lead_id).catch(()=>null);
  const message=await makeJourneyEmail(db,stage,{...publisher,state:resolveDpaOfferState(lead)??undefined},tracking);
  const api=Deno.env.get("RESEND_API_KEY");
  if(!api)throw Error("Email provider unavailable");
  const latest=checked(await db.from("prephub_autopilot_snapshot").select("email").eq("id",job.lead_id).single());
  if(latest.email.trim().toLowerCase()!==email||!checked(await db.rpc("prephub_dpa_journey_job",params)))return null;
  const creditId="creditTemplateId" in message?message.creditTemplateId:null;
  if(creditId&&!(await creditHandoff(db,job.lead_id))?.pending)return null;
  if(!ownerException&&!checked(await db.rpc("prephub_engagement_reserve_touch",{p_lead:job.lead_id,p_channel:"email",p_action:job.id})))
    return {defer:new Date(Date.now()+60*60000).toISOString(),reason:"DPA journey waiting for the contact cap"};
  const limit=await reserveDatedNurtureSlot(job);
  if(limit)return limit;
  const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8500),
    headers:{Authorization:"Bearer "+api,"Content-Type":"application/json","Idempotency-Key":"dpa-journey/"+job.id},
    body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
      to:[email],subject:message.subject,html:tracking?.html(message.html)||message.html,text:message.text,
      headers:dpaUnsubscribeHeaders(publisher.unsubscribeUrl)})});
  const receipt=await response.json();
  if(!response.ok||!receipt.id)throw Error("DPA journey email acceptance unconfirmed ("+response.status+")");
  const watchSummary=step==="workshop_watched"&&stage.watched_percent!=null
    ? `Workshop watched · ${stage.watched_percent}%` : "";
  checked(await db.from("lead_communications").upsert({id:job.id,lead_id:job.lead_id,provider:"resend",channel:"email",
    direction:"outbound",template_key:"prephub_dpa_journey_"+step,subject:message.subject,summary:watchSummary,status:"sent",
    provider_message_id:receipt.id,metadata:{journey_step:step,credit_template_id:creditId,owner_test:ownerException,audience:ownerException?"owner test":null,workshop_percent:stage.watched_percent,test:lead.assessment?.test_cohort?.is_test===true}},{onConflict:"id",ignoreDuplicates:true}));
  await tracking?.bind(receipt.id);
  return String(receipt.id);
}

async function deferNurtureForDot(job:any) {
  const defer=checked(await db.rpc("prephub_defer_dot_nurture",{p_at:job.available_at}));
  return {defer,reason:"Moved one Eastern day for the Dot email"};
}

async function reserveDatedNurtureSlot(job:any) {
  const decision=checked(await db.rpc("prephub_dated_email_reserve_nurture",{p_lead:job.lead_id,p_action:job.id}));
  if(decision==="allowed")return null;
  if(decision==="defer_day")return await deferNurtureForDot(job);
  return {defer:new Date(Date.now()+60*60000).toISOString(),reason:"Scheduled email waiting for the contact cap"};
}

async function leadEmail(job:any) {
  if(checked(await db.rpc("prephub_dated_email_displaces_nurture",{p_lead:job.lead_id})))
    return await deferNurtureForDot(job);
  if(String(job.event_key||"").startsWith("dpa-journey:"))return await sendDpaJourney(job);
  const nancy=/^(?:dot-)?nancy:/.test(String(job.event_key||""));
  const nancyCurrent=async ()=>!nancy||checked(await db.rpc("prephub_nancy_catch_up_current",{p_job:job.id}));
  if(!await nancyCurrent())return null;
  const recovery=String(job.event_key||"").startsWith("access-recovery:");
  const scoreStep=String(job.event_key||"").startsWith("next-step:");
  const weekly75=String(job.event_key||"").startsWith("next-step:weekly75:");
  const creditReminder=String(job.event_key||"").startsWith("next-step:credit-application:");
  const nancyApplication=nancy&&String(job.event_key||"").split(":")[2]==="application_start";
  const credit=creditReminder||nancyApplication ? await creditHandoff(db,job.lead_id) : null;
  if((creditReminder||credit)&&!credit?.pending)return null;
  if(!weekly75 && String(job.subject||"").toLowerCase()==="pick up your prephub plan")return null;
  const weeklyCurrent=async ()=>!weekly75||checked(await db.rpc("prephub_weekly_75_current",{
    p_lead:job.lead_id,p_key:job.event_key,p_channel:"email"
  }));
  const emailGate=job.purpose==="consent"||recovery||scoreStep?"prephub_audit_consent_email_allowed":"prephub_audit_allowed_email";
  const checkRelease=async ()=>{
    const settings=checked(await db.from("prephub_autopilot_settings").select("enabled,paused,pilot_lead_id").eq("id",true).single());
    return !settings.paused&&(!scoreStep||settings.enabled&&(!settings.pilot_lead_id||settings.pilot_lead_id===job.lead_id));
  };
  const retryLater=()=>({defer:new Date(Date.now()+60*60000).toISOString(),reason:"Lead email paused"});
  if((recovery||scoreStep||nancy)&&!await checkRelease())return retryLater();
  if(!await nancyCurrent()||!await weeklyCurrent()||!checked(await db.rpc(emailGate,{p_lead:job.lead_id})))return null;
  const lead=checked(await db.from("prephub_autopilot_snapshot").select("email,first_name,nurture_track,claimed_at,last_seen_at").eq("id",job.lead_id).single());
  if(recovery&&(lead.claimed_at||lead.last_seen_at))return null;
  if(scoreStep&&checked(await db.rpc("prephub_access_priority_pending",{p_lead:job.lead_id})))
    return {defer:new Date(Date.now()+60*60000).toISOString(),reason:"Priority one-tap access email is pending"};
  const email=lead.email.toLowerCase().trim();
  const day=new Date(Date.now()-24*3600000).toISOString();
  const latest=checked(await db.from("lead_communications").select("occurred_at")
    .eq("lead_id",job.lead_id).eq("channel","email").eq("direction","outbound")
    .gte("occurred_at",day).order("occurred_at",{ascending:false}).limit(1).maybeSingle());
  const exceptionArgs={p_job:job.id,p_email:email};
  const recoveryException=recovery&&checked(await db.rpc("prephub_recovery_email_exception",{...exceptionArgs,p_reserve:false}));
  if(latest&&!recoveryException)return {defer:new Date(Date.parse(latest.occurred_at)+24*3600000).toISOString()};
  const key=Deno.env.get("RESEND_API_KEY");
  if(!key)throw Error("Resend credentials unavailable");
  const publisher=await dpaEmailPublisher(db,email);
  const contactLink="https://www.dpahelpcenter.com/prephub/call-permission.html#"+encodeURIComponent(job.content);
  const tracking=job.purpose==="next_step"?await emailActivity(db,job.lead_id):null;
  let applicationURL="https://www.dpahelpcenter.com/application/";
  const preparationURL=tracking?tracking.link(await prephubEntry(db,job.lead_id)):"";
  if(job.purpose==="next_step"&&lead.nurture_track==="dpa"){
    const applicationRef=checked(await db.rpc("prephub_issue_application_ref",{p_lead:job.lead_id}));
    const oneTap=new URL(await prephubEntry(db,job.lead_id,"application"));
    oneTap.searchParams.set("ref",applicationRef);
    applicationURL=tracking?tracking.link(oneTap.href):oneTap.href;
  }
  const handoff=credit?creditEmail(await creditTemplate(db,creditFollowUp,"email"),
    {...credit,application_url:applicationURL},publisher,applicationURL):null;
  const subject=handoff?.subject||job.subject;
  const body=handoff?.html||renderDpaAuditEmail(job.purpose,{
    ...publisher,firstName:lead.first_name,subject:job.subject,message:job.content,
    contactUrl:contactLink,preparationUrl:preparationURL,applicationUrl:applicationURL
  });
  if((recovery||scoreStep||nancy)&&!await checkRelease())return retryLater();
  if(!await nancyCurrent()||!await weeklyCurrent()||!checked(await db.rpc(emailGate,{p_lead:job.lead_id})))return null;
  if(credit&&!(await creditHandoff(db,job.lead_id))?.pending)return null;
  const reserved=recoveryException
    ?checked(await db.rpc("prephub_recovery_email_exception",{...exceptionArgs,p_reserve:true}))
    :checked(await db.rpc("prephub_engagement_reserve_touch",{p_lead:job.lead_id,p_channel:"email",p_action:job.id}));
  if(!reserved)return {defer:new Date(Date.now()+60*60000).toISOString()};
  const limit=await reserveDatedNurtureSlot(job);
  if(limit)return limit;
  const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8500),
    headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"prephub-audit/"+job.id},
    body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
      to:[email],subject,html:tracking?tracking.html(body):body,...(handoff?{text:handoff.text}:{}),
      headers:dpaUnsubscribeHeaders(publisher.unsubscribeUrl)})});
  if(!response.ok)throw Error("Resend rejected the email ("+response.status+")");
  const result=await response.json();
  if(!result.id)throw Error("Resend receipt missing");
  checked(await db.from("lead_communications").insert({lead_id:job.lead_id,provider:"resend",channel:"email",
    direction:"outbound",template_key:handoff?"prephub_credit_"+creditFollowUp:recovery?"prephub_access_recovery":"prephub_audit_"+job.purpose,subject,status:"sent",provider_message_id:result.id,
    ...(recoveryException?{metadata:{approval:"Doug batch one-tap release 2026-12-04",outbox_job_id:job.id}}:{})}));
  await tracking?.bind(String(result.id));
  return String(result.id);
}

async function signConsent(req:Request,token:string){
  if(!validToken.test(token)||!["GET","POST"].includes(req.method))return json({error:"This link is unavailable."},404);
  const body=req.method==="POST"?await req.json():null;
  if(req.method==="POST"&&body?.agree!=="YES")return json({error:"Select the consent box to confirm."},400);
  const profile=checked(await db.rpc("prephub_audit_consent_link",{p_token:token,p_sign:body?.agree==="YES"}));
  return profile?json(profile):json({error:"This link expired or is unavailable."},404);
}

async function deliver(){
  const jobs=checked(await db.rpc("prephub_audit_claim"))||[];
  for(const job of jobs){
    let status="needs_review",provider_id=null,detail=null;
    try{
      const ownerSms = job.channel === "sms" && !["consent","next_step"].includes(job.purpose);
      if(ownerSms){
        checked(await db.from("prephub_audit_outbox").update({
          status:"blocked",detail:"Logged in Business Alerts",
        }).eq("id",job.id).eq("status","sending"));
        continue;
      }
      const result=await (["consent","next_step"].includes(job.purpose)?leadEmail(job):ownerDelivery(job));
      if(result&&typeof result==="object"){
        checked(await db.from("prephub_audit_outbox").update({status:"pending",available_at:result.defer,
          detail:result.reason||"Deferred under the contact cap"}).eq("id",job.id).eq("status","sending"));
        continue;
      }
      provider_id=result;
      status=provider_id?"sent":"blocked";
      if(!provider_id)detail="Consent, contact limit, or opt-out blocked this send";
    }catch(e){
      detail=e instanceof Error?e.message:"Provider acceptance not confirmed";
    }
    checked(await db.from("prephub_audit_outbox").update({status,provider_id,detail,
      sent_at:provider_id?new Date().toISOString():null}).eq("id",job.id).eq("status","sending"));
  }
  return jobs.length;
}

async function sendDotEmail(job:any,api:string,kind:"dated"|"thanks") {
  const procedure=kind==="dated"?"prephub_dated_email":"prephub_dot_thanks";
  const identity={p_job:job.job_id,p_email:job.email};
  let submitted=false;
  const complete=(status:string,provider:string|null,subject:string|null)=>
    db.rpc(procedure+"_finish",{p_job:job.job_id,p_status:status,p_provider:provider,p_subject:subject}).then(checked);
  try {
    const now=Date.now();
    const publisher=await dpaEmailPublisher(db,job.email);
    const event=nextPrepHubWebinar(now);
    const invite=await monthlyInvite(job.lead_id,event,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const register=MONTHLY_SITE+"/webinar/prephub-live/#invite="+encodeURIComponent(invite);
    const presentation={...publisher,firstName:job.first_name,login:await prephubEntry(db,job.lead_id),register,now};
    const message=kind==="thanks"?renderPrepHubDotThanks({...presentation,callerId:job.caller_id}):
      renderDatedPrepHubReminder(job.script,{
        ...presentation,followUpSubject:job.follow_up_subject,
        interest:base+"/functions/v1/prephub-followup-worker?"+
          new URLSearchParams({job_id:job.job_id,token:job.interest_token}).toString()
      });
    const proof=kind==="thanks"?{...identity,p_caller:job.caller_id}:identity;
    if(!checked(await db.rpc(procedure+"_authorize",proof))){
      await complete("skipped",null,null);
      return false;
    }
    submitted=true;
    const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer "+api,"Content-Type":"application/json","Idempotency-Key":"prephub-"+kind+"/"+job.job_id},
      body:JSON.stringify({
        from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
        to:[job.email],reply_to:"info@dpahelpcenter.com",...message,
        headers:dpaUnsubscribeHeaders(publisher.unsubscribeUrl)
      })});
    const receipt=await response.json();
    if(!response.ok||!receipt.id)throw Error("Dot email acceptance unconfirmed");
    return await complete("sent",receipt.id,message.subject);
  }catch{
    await complete(submitted?"uncertain":"skipped",null,null).catch(()=>false);
    return false;
  }
}

async function dispatchDotEmails(kind:"dated"|"thanks") {
  // The SQL release gate is checked before a recipient is selected or a provider request can start.
  const api=Deno.env.get("RESEND_API_KEY");
  if(!api)return {claimed:0,sent:0};
  const jobs=checked(await db.rpc(kind==="dated"?"prephub_dated_email_claim":"prephub_dot_thanks_claim"))||[];
  const results=await Promise.all(jobs.map((job:any)=>sendDotEmail(job,api,kind)));
  return {claimed:jobs.length,sent:results.filter(Boolean).length};
}

Deno.serve(async req=>{
  const url=new URL(req.url);
  try{
    if(req.method==="OPTIONS")return new Response(null,{headers:cors});
    if(url.searchParams.get("action")==="application-visit"&&req.method==="POST"){
      const body=await req.json();
      if(typeof body.ref==="string"&&validToken.test(body.ref))
        checked(await db.rpc("prephub_visit_application_ref",{p_token:body.ref}));
      return new Response(null,{status:204,headers:cors});
    }
    if(url.searchParams.has("consent"))return await signConsent(req,url.searchParams.get("consent")||"");
    if(req.method!=="POST")return json({error:"Use POST"},405);
    const secret=checked(await db.rpc("prephub_autopilot_secret"));
    if(!secret||!same(req.headers.get("x-worker-secret")||"",secret))return json({error:"Unauthorized"},401);
    const action=url.searchParams.get("action");
    if(action==="dated-reminder"||action==="dot-thanks")
      return json({ok:true,...await dispatchDotEmails(action==="dated-reminder"?"dated":"thanks")});
    const queued=action==="send-consent"?checked(await db.rpc("prephub_audit_request_consent")):
      action==="send-steps"?checked(await db.rpc("prephub_audit_enqueue_steps")):undefined;
    return json({ok:true,queued,processed:await deliver()});
  }catch{
    return json({error:"PREPHUB audit unavailable"},503);
  }
});
