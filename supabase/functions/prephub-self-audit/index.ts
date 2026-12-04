import {renderDpaAuditEmail} from "../../../manager/dpa-email-brand.mjs";
import {dpaEmailPublisher,dpaUnsubscribeHeaders} from "../_shared/dpa-email-publisher.ts";
import {makeJourneyEmail} from "../_shared/dpa-journey.ts";
import {emailActivity} from "../_shared/prephub-email-activity.ts";
import {prephubEntry} from "../_shared/prephub-entry.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { signedOptOut } from "../_shared/webinar-email.ts";

const base=Deno.env.get("SUPABASE_URL")!;
const db=createClient(base,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const ownerEmail="drtglobal@gmail.com";
const reportEmail="drtglobal@gmail.com";
const ownerPhone="+16892828783";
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
  const ready=job.channel==="email" && job.subject==="PREPHUB lead reached 100%" && String(job.event_key).startsWith("ready:");
  let content=job.content+" "+(halfHour?manager+"?view=self-audit":manager);
  let html:string|undefined;
  if(ready){
    const [lead,settings]=await Promise.all([
      db.from("prephub_leads").select("first_name,last_name,phone,nurture_state").eq("id",job.lead_id).single().then(checked),
      db.from("prephub_autopilot_settings").select("dpa_webinar").eq("id",true).single().then(checked)
    ]);
    const digits=String(lead.phone||"").replace(/\D/g,"").replace(/^1(?=\d{10}$)/,"");
    const phone=/^\d{10}$/.test(digits)?"+1"+digits:"";
    const name=[lead.first_name,lead.last_name].filter(Boolean).join(" ")||"PREPHUB lead";
    const state=lead.nurture_state==="FL"?"Florida":lead.nurture_state==="GA"?"Georgia":"State unknown";
    const opener=String(job.content).split("Opener: ").at(1)||"Congratulations on reaching 100% readiness. I can help with the next step in your application.";
    const workshop="https://www.dpahelpcenter.com/webinar/"+(settings.dpa_webinar?encodeURIComponent(settings.dpa_webinar):"");
    const application="https://www.dpahelpcenter.com/application/";
    content=[name,phone||"Phone unavailable",state,"Readiness: 100%","Opener: "+opener,"Workshop: "+workshop,"Application: "+application].join("\n");
    html='<p><strong>'+escape(name)+'</strong> · '+(phone?'<a href="tel:'+phone+'">'+phone+'</a>':"Phone unavailable")+
      ' · '+escape(state)+' · 100% readiness</p><p>Opener: '+escape(opener)+'</p><p><a href="'+escape(workshop)+
      '">Workshop</a> · <a href="'+application+'">Application</a></p>';
  }
  if(job.channel==="email"){
    const key=Deno.env.get("RESEND_API_KEY");
    if(!key)throw Error("Resend credentials unavailable");
    const response=await fetch("https://api.resend.com/emails",{method:"POST",
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"prephub-audit/"+job.id},
      body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
        to:[halfHour?reportEmail:ownerEmail],subject:job.subject,text:content,...(html?{html}:{})}),signal:AbortSignal.timeout(8500)});
    if(!response.ok)throw Error("Resend rejected the alert ("+response.status+")");
    const result=await response.json();
    if(!result.id)throw Error("Resend receipt missing");
    return String(result.id);
  }

  if(!checked(await db.rpc("prephub_audit_owner_sms_allowed")))return null;
  const cfg=checked(await db.rpc("prephub_sms_config"));
  const account=cfg.account?.trim()||Deno.env.get("TWILIO_ACCOUNT_SID")?.trim();
  const service=Deno.env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim()||cfg.service;
  const token=Deno.env.get("TWILIO_AUTH_TOKEN")?.trim();
  if(!/^AC[0-9a-f]{32}$/i.test(account||"")||!/^MG[0-9a-f]{32}$/i.test(service||"")||!token)
    throw Error("Twilio messaging configuration unavailable");
  const response=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+account+"/Messages.json",{method:"POST",
    headers:{Authorization:"Basic "+btoa(account+":"+token)},
    body:new URLSearchParams({To:ownerPhone,MessagingServiceSid:service,
      Body:"DPA Help Center: "+content.slice(0,halfHour?580:270)+" Reply STOP to opt out."}),
    signal:AbortSignal.timeout(8500)});
  const result=await response.json();
  if(!response.ok||!/^SM[0-9a-f]{32}$/i.test(result.sid||""))
    throw Error("Twilio rejected the alert ("+response.status+(Number.isInteger(result.code)?"/"+result.code:"")+")");
  return String(result.sid);
}

const validToken=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const escape=(value:unknown)=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));

async function sendDpaJourney(job:any) {
  const step=String(job.event_key).split(":")[1];
  const params={p_lead:job.lead_id,p_step:step,p_channel:"email",p_sms_job:null};
  const stage=checked(await db.rpc("prephub_dpa_journey_job",params));
  if(!stage?.eligible)return null;
  const lead=checked(await db.from("prephub_autopilot_snapshot").select("email,assessment").eq("id",job.lead_id).single());
  const email=lead.email.trim().toLowerCase();
  const publisher=checked(await db.from("prephub_publisher_settings").select("business_name,mailing_address").eq("id",true).single());
  if(!publisher.mailing_address)throw Error("Publisher address unavailable");
  const unsubscribe=new URL(base+"/functions/v1/webinar-public");
  unsubscribe.search=new URLSearchParams({action:"unsubscribe",email,sig:await signedOptOut(email,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)});
  const tracking=await emailActivity(db,job.lead_id).catch(()=>null);
  const message=await makeJourneyEmail(db,stage,{business:publisher.business_name,address:publisher.mailing_address,unsubscribeUrl:unsubscribe.href},tracking);
  const api=Deno.env.get("RESEND_API_KEY");
  if(!api)throw Error("Email provider unavailable");
  const latest=checked(await db.from("prephub_autopilot_snapshot").select("email").eq("id",job.lead_id).single());
  if(latest.email.trim().toLowerCase()!==email||!checked(await db.rpc("prephub_dpa_journey_job",params)))return null;
  if(!checked(await db.rpc("prephub_engagement_reserve_touch",{p_lead:job.lead_id,p_channel:"email",p_action:job.id})))
    return {defer:new Date(Date.now()+60*60000).toISOString(),reason:"DPA journey waiting for the contact cap"};
  const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8500),
    headers:{Authorization:"Bearer "+api,"Content-Type":"application/json","Idempotency-Key":"dpa-journey/"+job.id},
    body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
      to:[email],subject:message.subject,html:tracking?.html(message.html)||message.html,text:message.text,
      headers:{"List-Unsubscribe":"<"+unsubscribe.href+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}})});
  const receipt=await response.json();
  if(!response.ok||!receipt.id)throw Error("DPA journey email acceptance unconfirmed ("+response.status+")");
  checked(await db.from("lead_communications").insert({lead_id:job.lead_id,provider:"resend",channel:"email",
    direction:"outbound",template_key:"prephub_dpa_journey_"+step,subject:message.subject,status:"sent",
    provider_message_id:receipt.id,metadata:{journey_step:step,workshop_percent:stage.watched_percent,test:lead.assessment?.test_cohort?.is_test===true}}));
  await tracking?.bind(receipt.id);
  return String(receipt.id);
}

async function leadEmail(job:any) {
  if(String(job.event_key||"").startsWith("dpa-journey:"))return await sendDpaJourney(job);
  const recovery=String(job.event_key||"").startsWith("access-recovery:");
  const scoreStep=String(job.event_key||"").startsWith("next-step:");
  const emailGate=job.purpose==="consent"||recovery||scoreStep?"prephub_audit_consent_email_allowed":"prephub_audit_allowed_email";
  const checkRelease=async ()=>{
    const settings=checked(await db.from("prephub_autopilot_settings").select("enabled,paused,pilot_lead_id").eq("id",true).single());
    return !settings.paused&&(!scoreStep||settings.enabled&&(!settings.pilot_lead_id||settings.pilot_lead_id===job.lead_id));
  };
  const retryLater=()=>({defer:new Date(Date.now()+60*60000).toISOString(),reason:"Lead email paused"});
  if((recovery||scoreStep)&&!await checkRelease())return retryLater();
  if(!checked(await db.rpc(emailGate,{p_lead:job.lead_id})))return null;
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
  const details=checked(await db.from("prephub_publisher_settings").select("business_name,mailing_address").eq("id",true).single());
  if(!details.mailing_address)throw Error("Publisher address unavailable");
  const unsubscribe=new URL(base+"/functions/v1/webinar-public");
  unsubscribe.search=new URLSearchParams({action:"unsubscribe",email,
    sig:await signedOptOut(email,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)});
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
  const body=renderDpaAuditEmail(job.purpose,{
    ...(await dpaEmailPublisher(db,email)),firstName:lead.first_name,subject:job.subject,message:job.content,
    contactUrl:contactLink,preparationUrl:preparationURL,applicationUrl:applicationURL
  });
  if((recovery||scoreStep)&&!await checkRelease())return retryLater();
  if(!checked(await db.rpc(emailGate,{p_lead:job.lead_id})))return null;
  const reserved=recoveryException
    ?checked(await db.rpc("prephub_recovery_email_exception",{...exceptionArgs,p_reserve:true}))
    :checked(await db.rpc("prephub_engagement_reserve_touch",{p_lead:job.lead_id,p_channel:"email",p_action:job.id}));
  if(!reserved)return {defer:new Date(Date.now()+60*60000).toISOString()};
  const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8500),
    headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"prephub-audit/"+job.id},
    body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
      to:[email],subject:job.subject,html:tracking?tracking.html(body):body,
      headers:dpaUnsubscribeHeaders(unsubscribe.href)})});
  if(!response.ok)throw Error("Resend rejected the email ("+response.status+")");
  const result=await response.json();
  if(!result.id)throw Error("Resend receipt missing");
  checked(await db.from("lead_communications").insert({lead_id:job.lead_id,provider:"resend",channel:"email",
    direction:"outbound",template_key:recovery?"prephub_access_recovery":"prephub_audit_"+job.purpose,subject:job.subject,status:"sent",provider_message_id:result.id,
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
    const queued=action==="send-consent"?checked(await db.rpc("prephub_audit_request_consent")):
      action==="send-steps"?checked(await db.rpc("prephub_audit_enqueue_steps")):undefined;
    return json({ok:true,queued,processed:await deliver()});
  }catch{
    return json({error:"PREPHUB audit unavailable"},503);
  }
});
