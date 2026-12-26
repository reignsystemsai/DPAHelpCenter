import { spaceText } from "../../../manager/text-spacing.mjs";
import { creditRpc, creditTextCopy, latestCreditJob } from "../_shared/credit-journey-send.ts";
import { instagramHandoff, instagramMessage } from "../_shared/prephub-instagram-handoff.ts";
import { approvalRcsChip, approvalRcsConfig } from "../_shared/approval-rcs.mjs";
import {helixVoiceMedia, transcribeHelixVoice} from "./helix-voice.mjs";
import {ownerForwardLeadId,suppressOwnerLeadAlert} from "../_shared/prephub-owner-ready-alert.mjs";
import {prephubPlanSms,resolveDpaOfferState,letsTalkSms} from "../../../manager/dpa-state-offer.mjs";
import {bookingLink} from "../_shared/booking-link.ts";
import {prephubEntry} from "../_shared/prephub-entry.ts";
import {dpaReadinessSmsSegments} from "../../../manager/dpa-readiness-templates.mjs";
import {makeJourneySms} from "../_shared/dpa-journey.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {renderSmsStep,approvedSmsFormat,stepTextKey} from "../../../manager/prephub-sms-plan.mjs";
import {createClient} from "npm:@supabase/supabase-js@2.112.3";
import {TEST_PHONE, SMS_SENDER_PHONE, outboundSmsRecipient, HELP_TEXT, STOP_TEXT, START_TEXT, smsText, smsKeyword, isOwnerAgentsReport, agentsReportMessages, localZone, deliveryWindow, webhookSignature} from "./policy.mjs";

const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const hook = url + "/functions/v1/prephub-sms";
const contactCardUrl=hook+"/dpa-help-center.vcf";
const contactCard=[
  "BEGIN:VCARD","VERSION:3.0","N:DPA Help Center;;;;",
  "FN:DPA Help Center","ORG:DPA Help Center",
  "TEL;TYPE=WORK,VOICE:"+SMS_SENDER_PHONE,
  "URL:https://www.dpahelpcenter.com/",
  "PHOTO;ENCODING=b;TYPE=JPEG:",
  " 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",
  "END:VCARD",""
].join("\r\n");
const creditQaSender = "+18333028953";
const envAccount = (Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim();
const token = (Deno.env.get("TWILIO_AUTH_TOKEN") || "").trim();
const envService = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim();
const providerHost = "https://messaging.twilio.com/v1/Services/";
const json = (data:unknown, status=200) => Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const xmlText = (value:string) => value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
function helixConfirmation(request:string) {
  const prefix="Got it, queued: ";
  const preview=prefix+request;
  return preview.length<=1600 ? preview : preview.slice(0,1599).replace(/[\uD800-\uDBFF]$/,"")+"…";
}
const twiml = (body:string|string[]="") => {
  const messages = Array.isArray(body) ? body : body ? [body] : [];
  const xml = messages.map(message => `<Message>${xmlText(message)}</Message>`).join("");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${xml}</Response>`,{headers:{"Content-Type":"application/xml"}});
};
function equal(a:string,b:string) {
  let bad=a.length^b.length;
  for(let i=0;i<Math.max(a.length,b.length);i++)bad|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);
  return bad===0;
}
async function rpc(name:string,args:Record<string,unknown>={}) {
  const {data,error}=await db.rpc(name,args);
  if(error)throw Error(name+":"+error.code);
  return data;
}
async function ownerHelixReply(body:string) {
  const allowed=await rpc("prephub_audit_owner_sms_allowed").catch(error=>{
    console.error("Helix owner text reply consent check failed",error instanceof Error ? error.message : "unknown error");
    return false;
  });
  return twiml(allowed ? body : "");
}
async function twilio(account:string,address:string,form?:Record<string,string>) {
  if(form?.Body)form={...form,Body:spaceText(form.Body)};
  const res=await fetch(address,{method:form?"POST":"GET",signal:AbortSignal.timeout(9000),headers:{Authorization:"Basic "+btoa(account+":"+token)},body:form?new URLSearchParams(form):undefined});
  return {ok:res.ok,status:res.status,data:await res.json()};
}

async function queueHelixVoice(media:ReturnType<typeof helixVoiceMedia>, sid:string, account:string, service:string) {
  if(!media)return;
  let acknowledgement="unconfirmed";
  try {
    const openaiKey=Deno.env.get("OPENAI_API_KEY");
    if(!openaiKey)throw Error("Transcription not configured");
    const mediaSid=Deno.env.get("TWILIO_MEDIA_API_KEY_SID");
    const mediaSecret=Deno.env.get("TWILIO_MEDIA_API_KEY_SECRET");
    const transcript=await transcribeHelixVoice(media,mediaSid&&mediaSecret?mediaSid:account,mediaSid&&mediaSecret?mediaSecret:token,openaiKey);
    if(!await rpc("doug_helix_voice_queue",{p_sid:sid,p_transcript:transcript}))return;
    if(await rpc("prephub_audit_owner_sms_allowed")){
      const receipt=await twilio(account,`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,{
        To:TEST_PHONE,From:SMS_SENDER_PHONE,MessagingServiceSid:service,Body:helixConfirmation(transcript),
      });
      if(receipt.ok&&receipt.data.to===TEST_PHONE&&receipt.data.from===SMS_SENDER_PHONE&&/^SM[0-9a-f]{32}$/i.test(receipt.data.sid))
        acknowledgement="accepted";
      else if(receipt.status>=400&&receipt.status<500)acknowledgement="failed";
    } else acknowledgement="suppressed";
  } catch { /* Do not replay a provider request with an uncertain receipt. */ }
  await rpc("doug_helix_voice_outcome",{p_sid:sid,p_ack:acknowledgement});
}

async function dispatchOwnerReminder(service:string,account:string,key?:string) {
  const reminder=await (key ? rpc("owner_sms_lifestyle_claim",{p_key:key}) : rpc("owner_sms_reminder_claim"));
  if(!reminder)return false;
  const attempt={p_id:reminder.attempt,p_sid:null as string|null};
  if(!await rpc("owner_sms_reminder_can_dispatch",{p_id:attempt.p_id})){
    await rpc("owner_sms_reminder_send_status",{...attempt,p_status:"canceled"});
    return false;
  }
  let status="uncertain";
  try {
    const receipt=await twilio(account,`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,{
      To:TEST_PHONE,From:SMS_SENDER_PHONE,MessagingServiceSid:service,Body:reminder.body,
      StatusCallback:hook+"?action=owner-delivery&attempt="+attempt.p_id,
    });
    if(receipt.ok&&receipt.data.to===TEST_PHONE&&receipt.data.from===SMS_SENDER_PHONE&&/^SM[0-9a-f]{32}$/i.test(receipt.data.sid)){
      attempt.p_sid=receipt.data.sid;
      status=["accepted","queued","sending","sent","delivered","failed","undelivered","canceled"].includes(receipt.data.status)
        ? receipt.data.status : "accepted";
    }else if(!receipt.ok&&receipt.status>=400&&receipt.status<500)status="failed";
  }catch{ /* An ambiguous provider response must never trigger an immediate retry. */ }
  await rpc("owner_sms_reminder_send_status",{...attempt,p_status:status});
  return true;
}

// Short personal booking link for texts: dpahelpcenter.com/35k?CODE (Florida), /call?CODE otherwise.
async function shortBookLink(leadId:string,state:string|null){
  const full=await bookingLink(leadId);
  const token=new URL(full).searchParams.get("t")||"";
  const code=await rpc("dpa_book_short_issue",{p_lead:leadId,p_token:token}).catch(()=>null);
  if(typeof code!=="string"||!/^[A-HJ-NP-Z2-9]{6}$/.test(code))return full;
  return "dpahelpcenter.com/"+(state==="FL"?"35k":"call")+"?"+code;
}
function welcomeSmsV2(firstName:string,score:number,state:string|null,link:string){
  const name=/^[A-Za-z][A-Za-z '-]{0,24}$/.test(firstName||"")?firstName.trim():"";
  const pct=Math.max(0,Math.min(100,Math.round(score)));
  const amount=state==="FL"?"$35,000":"";
  const middle=pct>=100
    ? (amount?"You could get up to "+amount+" toward your down payment / closing costs.":"You could get help toward your down payment / closing costs.")
    : "You're closer to homeownership than you think, and we want to tell you why.";
  return "DPA Help Center: Congrats"+(name?", "+name:"")+"!\n\nYour readiness score is "+pct+"%.\n\n"+middle+"\n\nBook your call:\n"+link+"\n\nReply STOP to opt out.";
}
async function planIntakeBody(details:any){
  const url=await prephubEntry(db,details.lead_id);
  const lead=await db.from("prephub_leads").select("assessment").eq("id",details.lead_id).single();
  if(lead.error)throw lead.error;
  if(instagramHandoff(lead.data?.assessment)) {
    return approvedSmsFormat(instagramMessage(details.first_name) + " " + url);
  }
  // Welcome text v2 (Dec 19 2026): score + one goal, book the call, on a short personal link.
  const state=resolveDpaOfferState(details);
  const body=welcomeSmsV2(details.first_name,Number(details.score)||0,state,await shortBookLink(details.lead_id,state));
  if(dpaReadinessSmsSegments(body).segments>2)throw Error("PREPHUB plan text exceeds two segments");
  return body;
}

async function ownerIntakeBody(details:any) {
  if(details.score===100)return await makeJourneySms(db,{...details,step:"ready"});
  if(!Number.isInteger(details.score)||details.score<0||details.score>=100)throw Error("Invalid owner readiness score");
  return await planIntakeBody(details);
}

async function send(job:any,service:string,account:string,journeyBody?:string) {
  let state="failed",sid=null,detail=null;
  const context=job.context||{};
  const first=/^[\p{L}\p{M}’' -]{1,55}$/u.test(String(job.first_name||""))?job.first_name:"there";
  const section={credit:"Credit Preparation",dti:"Income & DTI",income:"Income & DTI",employment:"Employment History",taxes:"Taxes",documents:"My Documents",savings:"Savings & Fees"}[String(context.section||"").toLowerCase()]||"your next checklist item";
  const body=journeyBody||(job.kind==="manual"?approvedSmsFormat(context.body):
    job.kind==="owner_forward"?approvedSmsFormat(context.hot_lead_summary ? context.hot_lead_summary+" "+context.link : `Reply from ${context.name||"a PREPHUB lead"}: '${context.body}' - ${context.link}`):
    job.is_test||["step","live"].includes(job.kind)?smsText(job.kind,first):renderSmsStep(stepTextKey(job.kind,context.section),{
      ...context,first_name:first,score:job.score==null?null:Math.max(0,Math.min(100,Number(job.score))),section,
      date:context.session_at?new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:"America/New_York"}).format(new Date(context.session_at)):null,
    }));
  if(/\{[a-z_]+\}/.test(body)){
    await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Required message details unavailable"});
    return {sent:false,state:"canceled"};
  }
  const credit = context.credit_journey === true || context.credit_qa_text === true;
  let outgoing=credit ? body : /^DPA Help Center:/i.test(body)?body.replace(/^DPA Help Center:/i,"DPA Help Center:"):"DPA Help Center: "+body;
  if(!credit&&job.kind!=="owner_forward"&&!job.is_test){
    for(const [path,destination] of [["prephub","prephub"],["application","application"]]){
      const url="https://www.dpahelpcenter.com/"+path+"/";
      if(!outgoing.includes(url))continue;
      const token=await rpc("prephub_issue_sms_entry",{p_job:job.id,p_destination:destination});
      if(token){
        const entry=context.daisy_application_link===true&&destination==="application"?"/application/#entry=":"/prephub/open.html#";
        // A page named in the link (like ?view=taxes) has to stay in front of the sign-in token.
        if(entry==="/prephub/open.html#")outgoing=outgoing.replace(/https:\/\/www\.dpahelpcenter\.com\/prephub\/(\?[a-z0-9_=&]+)?(?=\s|$)/g,(_all,page)=>"https://www.dpahelpcenter.com/prephub/open.html"+(page||"")+"#"+token);
        else outgoing=outgoing.replaceAll(url,"https://www.dpahelpcenter.com"+entry+token);
      }else if(context.daisy_application_link===true&&destination==="application"){
        await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Personal application link unavailable"});
        return {sent:false,state:"canceled"};
      }
    }
  }
  const destination=await rpc("prephub_sms_dispatch_destination",{p_job:job.id});
  if(destination!==job.phone||!outboundSmsRecipient(destination)){
    await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"SMS destination no longer matches the authorized recipient"});
    return {sent:false,state:"canceled"};
  }
  try {
    const endpoint=`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`;
    const from = credit ? creditQaSender : SMS_SENDER_PHONE;
    const form = {
      To:destination, From:from, ...(credit ? {} : {MessagingServiceSid:service}),
      Body:outgoing, StatusCallback:hook+"?action=delivery",
    };
    const attachCard=!credit&&await rpc("prephub_claim_first_sms_contact_card",{p_job:job.id,p_to:destination}).catch(()=>{
      console.warn("PREPHUB contact card claim unavailable");
      return false;
    });
    job.dispatched=true;
    let receipt=await twilio(account,endpoint,attachCard?{...form,MediaUrl:contactCardUrl}:form);
    // Only retry a definitive media-specific rejection, where no MMS was accepted.
    if(attachCard&&!receipt.ok&&!receipt.data.sid&&[21620,21621,21622].includes(Number(receipt.data.code))
      &&await rpc("prephub_sms_dispatch_destination",{p_job:job.id})===destination)
      receipt=await twilio(account,endpoint,form);
    const providerSid=receipt.ok&&/^SM[0-9a-f]{32}$/i.test(receipt.data.sid)?receipt.data.sid:null;
    if(providerSid&&(receipt.data.to!==destination||receipt.data.from!==from)){
      state="uncertain";
      detail="Twilio returned an unexpected sender or recipient for "+providerSid;
    } else {
      sid=providerSid;
      state=sid?"sent":"failed";
      detail=sid?null:String(receipt.data.code||receipt.status);
    }
    if(receipt.data.code===21610)await rpc("prephub_sms_inbound",{p_phone:job.phone,p_sid:"provider-stop-"+job.id,p_kind:"STOP",p_text:"Provider reported blocked messaging.",p_auto:true});
  } catch { state="uncertain";detail="Twilio acceptance could not be confirmed"; }
  await rpc("prephub_sms_complete",{p_id:job.id,p_status:state,p_sid:sid,p_detail:detail||body});
  return {sent:state==="sent",sid,state,detail};
}
Deno.serve(async req=>{
  if((req.method==="GET"||req.method==="HEAD")&&/^\/(functions\/v1\/)?prephub-sms\/dpa-help-center\.vcf$/.test(new URL(req.url).pathname))
    return new Response(req.method==="HEAD"?null:contactCard,{headers:{
      "Content-Type":"text/vcard","Content-Disposition":'attachment; filename="DPA Help Center.vcf"',
      "Cache-Control":"public, max-age=3600","X-Content-Type-Options":"nosniff"
    }});
  if(req.method!=="POST")return json({error:"POST required"},405);
  try {
    const query=new URL(req.url).searchParams;
    const action=query.get("action")||"inbound";
    const configuration=await rpc("prephub_sms_config");
    const service=envService||configuration.service;
    const account=configuration.account?.trim()||envAccount;
    const webhook=["inbound","delivery","owner-delivery","approval-rcs"].includes(action);
    const lifestyle=action==="lifestyle-owner";
    if(lifestyle){
      const bridgeKey=req.headers.get("x-lifestyle-owner-key")||"";
      if(!/^[A-Za-z0-9_-]{43}$/.test(bridgeKey))return json({error:"Unauthorized"},401);
      const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(bridgeKey));
      const digest=[...new Uint8Array(bytes)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
      if(!await rpc("owner_sms_bridge_validate",{p_hash:digest}))return json({error:"Unauthorized"},401);
    }
    if(!lifestyle&&!webhook&&(!configuration.worker||!equal(req.headers.get("x-prephub-sms-key")||"",configuration.worker)))return json({error:"Unauthorized"},401);
    const missing=[
      !/^AC[0-9a-f]{32}$/i.test(account)?"TWILIO_ACCOUNT_SID":null,
      !token?"TWILIO_AUTH_TOKEN":null,
      !/^MG[0-9a-f]{32}$/i.test(service||"")?"TWILIO_MESSAGING_SERVICE_SID":null,
    ].filter(Boolean);
    if(missing.length){
      const accountSidIssue=!account?"absent_or_blank":!account.startsWith("AC")?"wrong_prefix":account.length!==34?"wrong_length":"invalid_characters";
      return json(webhook?{error:"Twilio unavailable"}:{
        error:"Twilio configuration incomplete",missing,
        ...(missing.includes("TWILIO_ACCOUNT_SID")?{account_sid_issue:accountSidIssue}:{})
      },503);
    }
    if(lifestyle){
      const length=Number(req.headers.get("content-length"));
      if(length>4096)return json({error:"Request too large"},413);
      const text=await req.text();
      if(text.length>4096)return json({error:"Request too large"},413);
      let body:Record<string,unknown>;
      try{body=JSON.parse(text);}catch{return json({error:"Invalid request"},400);}
      if(body?.command==="status"&&Array.isArray(body.keys)&&body.keys.length<=20
        &&body.keys.every((key:unknown)=>typeof key==="string"&&/^lifestyle-[a-z0-9-]{4,72}$/.test(key))){
        return json({items:await rpc("owner_sms_lifestyle_status",{p_keys:body.keys})});
      }
      if(body?.command!=="queue"||typeof body.key!=="string"||!/^lifestyle-[a-z0-9-]{4,72}$/.test(body.key)
        ||typeof body.message!=="string"||typeof body.due!=="string"||!Array.isArray(body.alerts))return json({error:"Invalid reminder"},400);
      const id=await rpc("owner_sms_lifestyle_add",{p_key:body.key,p_body:body.message,p_due:body.due,p_send_at:body.alerts});
      if(body.dispatch===true)await dispatchOwnerReminder(service,account,body.key);
      return json({queued:true,id},202);
    }
    if(webhook){
      const limit=12000;
      if(Number(req.headers.get("content-length"))>limit)return json({error:"Request too large"},413);
      const body=await req.text();
      if(body.length>limit)return json({error:"Request too large"},413);
      const input=new URLSearchParams(body),attempt=query.get("attempt")||"";
      if(action==="owner-delivery"&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(attempt))return json({error:"Invalid reminder attempt"},400);
      const address=hook+(action==="approval-rcs"?"?action=approval-rcs":action==="owner-delivery"?"?action=owner-delivery&attempt="+attempt:action==="delivery"?"?action=delivery":"");
      if(!equal(req.headers.get("x-twilio-signature")||"",await webhookSignature(token,address,input))||input.get("AccountSid")!==account||
          (action!=="approval-rcs"&&input.get("MessagingServiceSid")&&input.get("MessagingServiceSid")!==service))return json({error:"Invalid Twilio signature"},403);
      const sid=input.get("MessageSid")||"";
      const sidPattern=(action==="inbound"||action==="approval-rcs")?/^(SM|MM)[0-9a-f]{32}$/i:/^SM[0-9a-f]{32}$/i;
      if(!sidPattern.test(sid))return json({error:"Missing MessageSid"},400);
      if(action==="approval-rcs"){
        const rcs=approvalRcsConfig(await rpc("doug_approval_rcs_config"));
        const from=input.get("From");
        if(!rcs||input.get("MessagingServiceSid")!==rcs.service||input.get("To")!==rcs.sender||
            (from!==TEST_PHONE&&from!=="rcs:"+TEST_PHONE))return json({error:"Unexpected RCS sender or recipient"},403);
        const kind=smsKeyword(input.get("Body"),input.get("OptOutType"));
        if(kind!=="MESSAGE"){
          await rpc("prephub_sms_inbound",{p_phone:TEST_PHONE,p_sid:sid,p_kind:kind,
            p_text:input.get("Body")||"",p_auto:Boolean(input.get("OptOutType"))});
          return twiml();
        }
        if(input.get("OptOutType"))return twiml();
        const chip=approvalRcsChip(input);
        if(chip)await rpc("doug_approval_rcs_reply",{p_sid:sid,p_token:chip.token,p_decision:chip.decision});
        return twiml();
      }
      if(action==="owner-delivery"){
        if(input.get("To")!==TEST_PHONE||input.get("From")!==SMS_SENDER_PHONE)return json({error:"Unexpected reminder numbers"},403);
        await rpc("owner_sms_reminder_send_status",{p_id:attempt,p_sid:sid,p_status:input.get("MessageStatus")||""});
        return twiml();
      }
      if(action==="delivery"){
        await rpc("prephub_sms_delivery",{p_sid:sid,p_status:input.get("MessageStatus")||"",p_code:input.get("ErrorCode")});
        return twiml();
      }
      if(![SMS_SENDER_PHONE,creditQaSender].includes(input.get("To")||""))return json({error:"Unexpected PREPHUB sender"},403);
      const type=smsKeyword(input.get("Body"),input.get("OptOutType"));
      const automatic=Boolean(input.get("OptOutType"));
      if(input.get("From")===TEST_PHONE&&input.get("To")===SMS_SENDER_PHONE){
        const approvalReply=(input.get("Body")??"").trim().match(/^(YES|NO)\s+(A[0-9A-F]{8})$/i);
        if(!automatic&&type==="MESSAGE"&&approvalReply){
          await rpc("doug_approval_sms_reply",{p_sid:sid,p_code:approvalReply[2].toUpperCase(),p_decision:approvalReply[1].toUpperCase()});
          return twiml();
        }
        if(isOwnerAgentsReport(input)){
          const report=await rpc("doug_helix_agents_report_sms",{p_sid:sid});
          return twiml(typeof report==="string" ? agentsReportMessages(report) : "");
        }
        const reminderReply=await rpc("owner_sms_multi_reply",{p_sid:sid,p_body:input.get("Body")||"",p_kind:type});
        if(!automatic&&type==="MESSAGE"&&reminderReply?.handled)
          return twiml(reminderReply.ambiguous?"Several reminders are open. Reply YES followed by the number shown in the reminder text.":"");
        if(!automatic&&type==="MESSAGE"){
          const command=(input.get("Body")??"").trim();
          if(command){
            if(Array.from(command).length>2000)
              return await ownerHelixReply("Helix did not queue this order because it exceeds 2,000 characters. Please shorten it and resend.");
            if(/^(?:YES|NO|STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT|HELP|INFO|START|UNSTOP)(?:\s|$)/i.test(command))
              return await ownerHelixReply("Helix did not queue this order because it starts with a reserved reply. Start your order with Helix and resend.");
            let ticket;
            try{
              ticket=await rpc("doug_helix_enqueue",{p_source:"sms",p_event:sid,p_request:command});
            }catch(error){
              console.error("Helix owner text intake failed",error instanceof Error ? error.message : "unknown error");
              return await ownerHelixReply("Helix could not confirm your order was queued. Check the job board before resending.");
            }
            if(!ticket?.id)
              return await ownerHelixReply("Helix could not confirm your order was queued. Check the job board before resending.");
            return ticket.created ? await ownerHelixReply("Helix queued your order. Ticket ID: "+ticket.id) : twiml();
          }

          const media=helixVoiceMedia(input,account,sid);
          if(media){
            if(await rpc("doug_helix_voice_claim",{p_sid:sid}))
              EdgeRuntime.waitUntil(queueHelixVoice(media,sid,account,service).catch(()=>{}));
            return twiml();
          }
          return await ownerHelixReply("Helix did not queue this message because it contained no order text or supported voice note. Please resend it as text.");
        }
      }
      const recorded=await rpc("prephub_sms_inbound",{p_phone:input.get("From"),p_sid:sid,p_kind:type,p_text:input.get("Body")||"",p_auto:automatic});
      if(!recorded||automatic)return twiml();
      if(type==="MESSAGE")await creditRpc(db,"sms_event",{
        p_phone:input.get("From"),p_sid:sid,p_text:input.get("Body")||"",
      }).catch(()=>null);
      const stopCopy=type==="STOP"?await creditRpc(db,"stop_copy",{p_phone:input.get("From")}).catch(()=>null):null;
      return twiml(spaceText(type==="HELP"?HELP_TEXT:type==="STOP"?(stopCopy||STOP_TEXT):type==="START"?START_TEXT:""));
    }
    if(action==="helix-voice-recover"){
      const sid=await rpc("doug_helix_claim_voice_retry");
      if(typeof sid!=="string")return json({status:"idle"});
      EdgeRuntime.waitUntil((async()=>{
        try {
          if(!/^(SM|MM)[0-9a-f]{32}$/i.test(sid))throw Error("Invalid voice receipt");
          const messageUrl=`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages/${sid}`;
          const message=await twilio(account,messageUrl+".json");
          if(!message.ok||message.data.sid!==sid||message.data.account_sid!==account||
              message.data.from!==TEST_PHONE||message.data.to!==SMS_SENDER_PHONE||String(message.data.num_media)!=="1")
            throw Error("Unverified owner voice receipt");
          const mediaList=await twilio(account,messageUrl+"/Media.json");
          const file=mediaList.data.media_list?.[0];
          if(!mediaList.ok||!/^ME[0-9a-f]{32}$/i.test(file?.sid??""))
            throw Error("Voice file unavailable");
          const params=new URLSearchParams({NumMedia:"1",MediaContentType0:file.content_type??"",
            MediaUrl0:messageUrl+"/Media/"+file.sid});
          const media=helixVoiceMedia(params,account,sid);
          if(!media)throw Error("Unsupported voice media");
          await queueHelixVoice(media,sid,account,service);
        }catch{await rpc("doug_helix_voice_outcome",{p_sid:sid,p_ack:"unconfirmed"});}
      })().catch(()=>{}));
      return json({status:"recovering"},202);
    }
    if(action==="helix-outage-notice"){
      const outage=await rpc("doug_helix_claim_outage_notice");
      if(typeof outage!=="string")return json({status:"idle"});
      let outcome="uncertain";
      try {
        if(!await rpc("prephub_audit_owner_sms_allowed")){
          outcome="suppressed";
        }else{
          const receipt=await twilio(account,`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,{
            To:TEST_PHONE,From:SMS_SENDER_PHONE,MessagingServiceSid:service,
            Body:"Helix dispatch is down. Gatekeeper has your request in the queue and is holding it for follow-up.",
          });
          if(receipt.ok&&receipt.data.to===TEST_PHONE&&receipt.data.from===SMS_SENDER_PHONE&&
            /^SM[0-9a-f]{32}$/i.test(receipt.data.sid))outcome="accepted";
          else if(receipt.status>=400&&receipt.status<500)outcome="failed";
        }
      } finally {
        await rpc("doug_helix_finish_outage_notice",{p_outage:outage,p_status:outcome});
      }
      return json({status:outcome});
    }
    if(action==="owner-command-confirm"){
      const id=query.get("ticket")||"";
      if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))return json({error:"Invalid ticket ID"},400);
      const command=await rpc("doug_helix_claim_confirmation",{p_id:id});
      if(typeof command!=="string")return json({error:"Confirmation unavailable or already claimed"},409);
      const receipt=await twilio(account,`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,{
        To:TEST_PHONE,From:SMS_SENDER_PHONE,MessagingServiceSid:service,Body:helixConfirmation(command),
      });
      const accepted=receipt.ok && receipt.data.to===TEST_PHONE && receipt.data.from===SMS_SENDER_PHONE &&
        /^SM[0-9a-f]{32}$/i.test(receipt.data.sid);
      return json({accepted,status:accepted?receipt.data.status:"unconfirmed"},accepted?200:502);
    }
    if(action==="provider-check"||action==="configure-inbound"){
      const address=providerHost+service;
      const current=await twilio(account,address);
      const senders=await twilio(account,address+"/PhoneNumbers");
      if(!current.ok||!senders.ok||!senders.data.phone_numbers?.some((n:any)=>n.phone_number===SMS_SENDER_PHONE))
        return json({error:"Could not verify the approved sender in the Messaging Service",provider_status:current.status},409);
      const inbound=current.data.inbound_request_url;
      if(action==="provider-check")return json({ok:true,webhook:inbound===hook&&!current.data.use_inbound_webhook_on_number,existing_webhook:Boolean(inbound)});
      if(inbound&&inbound!==hook)return json({error:"Existing Messaging Service webhook requires coordination"},409);
      const changed=await twilio(account,address,{InboundRequestUrl:hook,InboundMethod:"POST",UseInboundWebhookOnNumber:"false"});
      return json({ok:changed.ok&&changed.data.inbound_request_url===hook&&!changed.data.use_inbound_webhook_on_number},changed.ok?200:502);
    }
    if(action==="owner-receipt"){
      const sid=new URL(req.url).searchParams.get("sid")||"";
      if(!await rpc("prephub_sms_owner_receipt_allowed",{p_sid:sid}))
        return json({error:"Unknown owner receipt"},404);
      const receipt=await twilio(account,`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages/${sid}.json`);
      if(!receipt.ok||receipt.data.sid!==sid||receipt.data.account_sid!==account)
        return json({error:"Twilio message lookup failed"},502);
      return json({sid,to:receipt.data.to,from:receipt.data.from,status:receipt.data.status,
        direction:receipt.data.direction,error_code:receipt.data.error_code??null,
        owner_recipient:[TEST_PHONE,"+13055189384"].includes(receipt.data.to),sender_matched:[SMS_SENDER_PHONE,creditQaSender].includes(receipt.data.from)});
    }
    if(action==="test-status"){
      const job=await rpc("prephub_sms_test_context");
      if(!job)return json({error:"No test attempt recorded"},404);
      const query=new URLSearchParams({To:TEST_PHONE,From:SMS_SENDER_PHONE,PageSize:"20"});
      const receipt=await twilio(account,`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json?${query}`);
      if(!receipt.ok||!Array.isArray(receipt.data.messages))return json({error:"Twilio message history unavailable"},502);
      const timestamp=Date.parse(job.attempted_at);
      const matches=receipt.data.messages.filter((m:any)=>m.account_sid===account&&m.messaging_service_sid===service&&
        m.to===TEST_PHONE&&m.from===SMS_SENDER_PHONE&&/^SM[0-9a-f]{32}$/i.test(m.sid)&&
        (job.provider_id?job.provider_id===m.sid:Math.abs(Date.parse(m.date_created)-timestamp)<120000&&m.body===spaceText(smsText("welcome","Doug"))));
      if(matches.length!==1)return json({error:"Could not uniquely match the test message",matches:matches.length},409);
      const message=matches[0];
      if(job.status==="working")await rpc("prephub_sms_complete",{p_id:job.id,p_status:"sent",p_sid:message.sid,p_detail:null});
      if(["delivered","failed","undelivered"].includes(message.status))await rpc("prephub_sms_delivery",{
        p_sid:message.sid,p_status:message.status,p_code:message.error_code?String(message.error_code):null
      });
      return json({ok:true,status:message.status,provider_reference_present:true});
    }
    if(action==="test"){
      const job=await rpc("prephub_sms_test",{p_phone:TEST_PHONE});
      if(job)job.is_test=true;
      if(!job)return json({error:"Test already attempted or Doug’s test lead is unavailable"},409);
      return json(await send(job,service,account));
    }
    if (action === "credit-qa-send-approved") {
      const lookup = await twilio(account,
        `https://api.twilio.com/2010-04-01/Accounts/${account}/IncomingPhoneNumbers.json?` +
        new URLSearchParams({PhoneNumber:creditQaSender}));
      const sender = lookup.ok && lookup.data.incoming_phone_numbers?.some((n:any) =>
        n.phone_number === creditQaSender && n.capabilities?.sms === true);
      if (!sender) return json({error:"Toll-free QA sender unavailable"},409);
      const previews = await Promise.all(["p","a"].map(async path => {
        const response = await fetch("https://www.dpahelpcenter.com/s/"+path+"/",{signal:AbortSignal.timeout(5000)});
        return response.ok && (await response.text()).includes('src="/s/short.js"');
      }));
      if (!previews.every(Boolean)) return json({error:"Credit short links are not live"},409);
      const results = [];
      for (const job of await rpc("prephub_credit_qa_claim_approved_texts")) {
        if (job.phone !== TEST_PHONE || job.email?.toLowerCase() !== "drtglobal+prep1213@gmail.com" ||
            !job.is_test || job.context?.credit_qa_sender !== "tollfree_approved" ||
            !["n-day-0-3h-text","handoff-100-text"].includes(job.template_id)) continue;
        try {
          const message = await creditTextCopy(db,job);
          const result = await send(job,service,account,message);
          results.push({template:job.template_id,state:result.state});
        } catch {
          await rpc("prephub_sms_complete",{p_id:job.id,p_status:"uncertain",p_sid:null,p_detail:"Credit QA text acceptance could not be confirmed"});
          results.push({template:job.template_id,state:"uncertain"});
        }
      }
      return json({results});
    }
    if (action === "credit-qa-send-root") {
      const lookup = await twilio(account,
        `https://api.twilio.com/2010-04-01/Accounts/${account}/IncomingPhoneNumbers.json?` +
        new URLSearchParams({PhoneNumber:creditQaSender}));
      const sender = lookup.ok && lookup.data.incoming_phone_numbers?.some((n:any) =>
        n.phone_number === creditQaSender && n.capabilities?.sms === true);
      if (!sender) return json({error:"Toll-free QA sender unavailable"},409);
      const results = [];
      for (const job of await rpc("prephub_credit_qa_claim_root_done")) {
        if (job.phone !== TEST_PHONE || job.email?.toLowerCase() !== "drtglobal+prep1213@gmail.com" ||
            !job.is_test || job.context?.credit_qa_sender !== "tollfree_root" ||
            !["n-day-0-3h-text","handoff-100-text"].includes(job.template_id)) continue;
        try {
          const message = await creditTextCopy(db,job);
          const link=message.split("\n").find((line:string)=>/^dpahelpcenter[.]com\/[A-Z2-9]{5}$/.test(line));
          if (!link) throw Error("Missing root short link");
          const preview=await fetch("https://"+link,{signal:AbortSignal.timeout(5000)});
          if (!preview.ok || !(await preview.text()).includes('content="Start your application"')) {
            await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Root short link preview is unavailable"});
            results.push({template:job.template_id,state:"preview_unavailable"});
            continue;
          }
          const result = await send(job,service,account,message);
          results.push({template:job.template_id,state:result.state});
        } catch {
          await rpc("prephub_sms_complete",{p_id:job.id,p_status:"uncertain",p_sid:null,p_detail:"Credit QA text acceptance could not be confirmed"});
          results.push({template:job.template_id,state:"uncertain"});
        }
      }
      return json({results});
    }
    if(action!=="work")return json({error:"Unknown action"},404);
    try{for(let index=0;index<5;index++){if(!await dispatchOwnerReminder(service,account))break;}}
    catch(error){console.error("Owner reminder processing failed",error instanceof Error?error.message:"unknown");}
    for(const job of await rpc("prephub_claim_requested_owner_welcome")){
      await send(job,service,account);
    }
    for(const job of await rpc("prephub_claim_owner_cohort_intake_sms")){
      const params={p_job:job.id};
      try{
        if((job.phone!==TEST_PHONE&&job.phone!=="+13055189384")||!job.is_test||job.context?.owner_cohort_intake!==true)throw Error("Invalid owner cohort job");
        const details=await rpc("prephub_intake_sms_details",params);
        if(!details)throw Error("Owner intake permission unavailable");
        const body=await ownerIntakeBody(details);
        if(!await rpc("prephub_intake_sms_details",params)){
          await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"SMS permission changed"});
          continue;
        }
        await send(job,service,account,body);
      }catch{
        await rpc("prephub_sms_complete",{p_id:job.id,p_status:"failed",p_sid:null,p_detail:"Owner intake text preparation failed"});
      }
    }
    const jobs=await rpc("prephub_sms_claim");
    // One text that breaks must never strand the others claimed with it.
    for(const job of jobs)try{
      if(job.context?.requested_routing_test===true){
        if(await rpc("prephub_requested_test_sms_eligible",{p_job:job.id}))await send(job,service,account);
        else await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Requested SMS test is no longer eligible"});
        continue;
      }
      if(job.kind==="owner_forward"){
        const leadId=ownerForwardLeadId(job);
        if(!leadId){
          await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Owner alert is missing its lead"});
          continue;
        }
        const {data:lead,error}=await db.from("prephub_leads").select("lead_id,first_name,last_name,email,phone,assessment")
          .eq("id",leadId).maybeSingle();
        if(error){
          await rpc("prephub_sms_defer",{p_id:job.id,p_due:new Date(Date.now()+5*60000).toISOString(),p_reason:"Owner alert recipient could not be verified"});
          continue;
        }
        if(!lead||suppressOwnerLeadAlert(lead,TEST_PHONE)){
          await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Owner alert suppressed for test or unavailable lead"});
          continue;
        }
      }
      const zone=job.kind==="owner_forward"?"America/New_York":localZone(job);
      const now=Date.now();
      const ownerTest=job.context?.dpa_journey===true&&await rpc("prephub_owner_cohort_journey_cap_exempt",{
        p_lead:job.context.lead_id,p_channel:"sms",p_job:job.id
      });
      const next=ownerTest?now:deliveryWindow(now,zone,job.context?.credit_journey===true?8:9);
      if(next===null||next>now){
        await rpc("prephub_sms_defer",{p_id:job.id,p_due:next===null?new Date(now+30*60000).toISOString():new Date(next).toISOString(),p_reason:next===null?"Recipient time zone unverified":"Recipient quiet hours"});
        continue;
      }
      if(job.context?.credit_journey===true){
        const finishCredit=(status:string,receipt?:string)=>
          creditRpc(db,"finish",{p_id:job.id,p_status:status,p_receipt:receipt||null});
        const credit=await latestCreditJob(db,job.id);
        if(!credit||!await rpc("prephub_sms_eligible",{p_id:job.id})){
          await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Credit Journey stage or permission changed"});
          await finishCredit("blocked");
          continue;
        }
        let copy;
        try{copy=await creditTextCopy(db,credit);}
        catch{
          await rpc("prephub_sms_defer",{p_id:job.id,p_due:new Date(now+60*60000).toISOString(),p_reason:"Credit Journey link unavailable"});
          continue;
        }
        if(!await latestCreditJob(db,job.id)||!await rpc("prephub_sms_eligible",{p_id:job.id})){
          await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Credit Journey stage or permission changed"});
          await finishCredit("blocked");
          continue;
        }
        if(!await rpc("prephub_engagement_sms_touch",{p_job:job.id})){
          await rpc("prephub_sms_defer",{p_id:job.id,p_due:new Date(now+60*60000).toISOString(),p_reason:"Credit Journey contact spacing"});
          continue;
        }
        const outcome=await send(job,service,account,copy);
        await finishCredit(outcome?.sent?"accepted":outcome?.state==="uncertain"?"uncertain":"blocked",outcome?.sid);
        continue;
      }
      if(job.context?.dpa_journey===true){
        const params={p_lead:job.context.lead_id,p_step:job.context.step,p_channel:"sms",p_sms_job:job.id};
        const stage=await rpc("prephub_dpa_journey_job",params);
        if(!stage?.eligible||!await rpc("prephub_sms_eligible",{p_id:job.id})){
          await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"DPA milestone no longer eligible"});
          continue;
        }
        if(stage.hold_until){
          await rpc("prephub_sms_defer",{p_id:job.id,p_due:stage.hold_until,p_reason:"DPA milestone contact spacing"});
          continue;
        }
        let body;
        try{body=await makeJourneySms(db,stage);}
        catch{
          await rpc("prephub_sms_defer",{p_id:job.id,p_due:new Date(now+60*60000).toISOString(),p_reason:"Tracked DPA link unavailable"});
          continue;
        }
        const final=await rpc("prephub_dpa_journey_job",params);
        if(!final?.eligible||!await rpc("prephub_sms_eligible",{p_id:job.id})){
          await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"DPA milestone eligibility changed"});
        }else if(final.hold_until||!(
          await rpc("prephub_owner_cohort_journey_cap_exempt",{p_lead:job.context.lead_id,p_channel:"sms",p_job:job.id})
          ||await rpc("prephub_engagement_sms_touch",{p_job:job.id})
        )){
          await rpc("prephub_sms_defer",{p_id:job.id,p_due:final.hold_until||new Date(now+60*60000).toISOString(),p_reason:"DPA milestone contact spacing"});
        }else await send(job,service,account,body);
        continue;
      }
      const replacedStep=["step_7","step_14","step_30"].includes(job.kind)
        &&await rpc("prephub_weekly_75_replaces_text",{p_job:job.id});
      if(replacedStep){
        await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Replaced by weekly 75% follow-up"});
        continue;
      }
      const weeklyKey=job.context?.weekly_75_key;
      if(weeklyKey&&!await rpc("prephub_weekly_75_current",{p_lead:job.context.lead_id,p_key:weeklyKey,p_channel:"sms"})){
        await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"PREPHUB stage or permission changed"});
        continue;
      }
      let planBody:string|undefined;
      if(job.kind==="welcome"&&!job.is_test){
        const params={p_job:job.id};
        try{
          const details=await rpc("prephub_intake_sms_details",params);
          if(!details){
            await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Intake SMS permission unavailable"});
            continue;
          }
          if(Number.isInteger(details.score)&&details.score>=0&&details.score<=100){
            planBody=await planIntakeBody(details);
            const final=await rpc("prephub_intake_sms_details",params);
            if(!final){
              await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Intake SMS permission changed"});
              continue;
            }
            if(final.score!==details.score||final.section!==details.section||resolveDpaOfferState(final)!==resolveDpaOfferState(details)){
              await rpc("prephub_sms_defer",{p_id:job.id,p_due:new Date(Date.now()+5*60000).toISOString(),p_reason:"PREPHUB plan changed while preparing the text"});
              continue;
            }
          }
        }catch{
          await rpc("prephub_sms_defer",{p_id:job.id,p_due:new Date(now+60*60000).toISOString(),p_reason:"PREPHUB plan or one-tap link unavailable"});
          continue;
        }
      }
      if(await rpc("prephub_sms_eligible",{p_id:job.id})&&await rpc("prephub_audit_sms_guard",{p_job:job.id})){
        if(await rpc("prephub_engagement_sms_touch",{p_job:job.id}))await send(job,service,account,planBody);
        else await rpc("prephub_sms_defer",{p_id:job.id,p_due:new Date(now+60*60000).toISOString(),p_reason:"Another outreach channel was used in the last 24 hours"});
      }
      else await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Consent, cadence, registration, or release no longer valid"});
    }catch(error){
      const reason=error instanceof Error?error.message:"unknown";
      console.error("PREPHUB SMS job failed",job.id,job.kind,reason);
      // Once Twilio may have it, never send again. Before that, try again in 10 minutes.
      await (job.dispatched
        ?rpc("prephub_sms_complete",{p_id:job.id,p_status:"uncertain",p_sid:null,p_detail:"Sent to Twilio, but the result was not saved"})
        :rpc("prephub_sms_defer",{p_id:job.id,p_due:new Date(Date.now()+10*60000).toISOString(),p_reason:"Trying again: "+reason.slice(0,120)})
      ).catch(()=>console.error("PREPHUB SMS job could not be released",job.id));
    }
    return json({ok:true,claimed:jobs.length});
  }catch(error){
    console.error("PREPHUB SMS processing failed",error instanceof Error?error.message:"unknown");
    return json({error:"Processing failed"},500);
  }
});
