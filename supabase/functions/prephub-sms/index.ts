import {ownerForwardLeadId,suppressOwnerLeadAlert} from "../_shared/prephub-owner-ready-alert.mjs";
import {prephubPlanSms,resolveDpaOfferState} from "../../../manager/dpa-state-offer.mjs";
import {prephubEntry} from "../_shared/prephub-entry.ts";
import {dpaReadinessSmsSegments} from "../../../manager/dpa-readiness-templates.mjs";
import {makeJourneySms} from "../_shared/dpa-journey.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {renderSmsStep,approvedSmsFormat} from "../../../manager/prephub-sms-plan.mjs";
import {createClient} from "npm:@supabase/supabase-js@2.112.3";
import {TEST_PHONE, SMS_SENDER_PHONE, outboundSmsRecipient, HELP_TEXT, STOP_TEXT, START_TEXT, smsText, smsKeyword, localZone, deliveryWindow, webhookSignature} from "./policy.mjs";

const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const hook = url + "/functions/v1/prephub-sms";
const envAccount = (Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim();
const token = (Deno.env.get("TWILIO_AUTH_TOKEN") || "").trim();
const envService = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim();
const providerHost = "https://messaging.twilio.com/v1/Services/";
const json = (data:unknown, status=200) => Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const twiml = (body="") => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body?`<Message>${body}</Message>`:""}</Response>`,{headers:{"Content-Type":"application/xml"}});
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
async function twilio(account:string,address:string,form?:Record<string,string>) {
  const res=await fetch(address,{method:form?"POST":"GET",signal:AbortSignal.timeout(9000),headers:{Authorization:"Basic "+btoa(account+":"+token)},body:form?new URLSearchParams(form):undefined});
  return {ok:res.ok,status:res.status,data:await res.json()};
}
async function planIntakeBody(details:any){
  const url=await prephubEntry(db,details.lead_id);
  const body=prephubPlanSms({firstName:details.first_name,score:details.score,section:details.section,state:resolveDpaOfferState(details),url});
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
    job.is_test||["step","live"].includes(job.kind)?smsText(job.kind,first):renderSmsStep(job.kind,{
      ...context,first_name:first,score:job.score==null?null:Math.max(0,Math.min(100,Number(job.score))),section,
      date:context.session_at?new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:"America/New_York"}).format(new Date(context.session_at)):null,
    }));
  if(/\{[a-z_]+\}/.test(body)){
    await rpc("prephub_sms_complete",{p_id:job.id,p_status:"canceled",p_sid:null,p_detail:"Required message details unavailable"});
    return {sent:false,state:"canceled"};
  }
  let outgoing=body;
  if(job.kind!=="owner_forward"&&!job.is_test){
    for(const [path,destination] of [["prephub","prephub"],["application","application"]]){
      const url="https://www.dpahelpcenter.com/"+path+"/";
      if(!outgoing.includes(url))continue;
      const token=await rpc("prephub_issue_sms_entry",{p_job:job.id,p_destination:destination});
      if(token){
        const entry=context.daisy_application_link===true&&destination==="application"?"/application/#entry=":"/prephub/open.html#";
        outgoing=outgoing.replaceAll(url,"https://www.dpahelpcenter.com"+entry+token);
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
    const receipt=await twilio(account,`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,{
      To:destination,From:SMS_SENDER_PHONE,MessagingServiceSid:service,Body:outgoing,StatusCallback:hook+"?action=delivery",
    });
    const providerSid=receipt.ok&&/^SM[0-9a-f]{32}$/i.test(receipt.data.sid)?receipt.data.sid:null;
    if(providerSid&&(receipt.data.to!==destination||receipt.data.from!==SMS_SENDER_PHONE)){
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
  if(req.method!=="POST")return json({error:"POST required"},405);
  try {
    const action=new URL(req.url).searchParams.get("action")||"inbound";
    const configuration=await rpc("prephub_sms_config");
    const service=envService||configuration.service;
    const account=configuration.account?.trim()||envAccount;
    const webhook=action==="inbound"||action==="delivery";
    if(!webhook&&(!configuration.worker||!equal(req.headers.get("x-prephub-sms-key")||"",configuration.worker)))return json({error:"Unauthorized"},401);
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
    if(action==="inbound"||action==="delivery"){
      const limit=12000;
      if(Number(req.headers.get("content-length"))>limit)return json({error:"Request too large"},413);
      const body=await req.text();
      if(body.length>limit)return json({error:"Request too large"},413);
      const input=new URLSearchParams(body),address=hook+(action==="delivery"?"?action=delivery":"");
      if(!equal(req.headers.get("x-twilio-signature")||"",await webhookSignature(token,address,input))||input.get("AccountSid")!==account||
          (input.get("MessagingServiceSid")&&input.get("MessagingServiceSid")!==service))return json({error:"Invalid Twilio signature"},403);
      const sid=input.get("MessageSid")||"";
      if(!/^SM[0-9a-f]{32}$/i.test(sid))return json({error:"Missing MessageSid"},400);
      if(action==="delivery"){
        await rpc("prephub_sms_delivery",{p_sid:sid,p_status:input.get("MessageStatus")||"",p_code:input.get("ErrorCode")});
        return twiml();
      }
      if(input.get("To")!==SMS_SENDER_PHONE)return json({error:"Unexpected PREPHUB sender"},403);
      const type=smsKeyword(input.get("Body"),input.get("OptOutType"));
      const automatic=Boolean(input.get("OptOutType"));
      const recorded=await rpc("prephub_sms_inbound",{p_phone:input.get("From"),p_sid:sid,p_kind:type,p_text:input.get("Body")||"",p_auto:automatic});
      if(!recorded||automatic)return twiml();
      return twiml(type==="HELP"?HELP_TEXT:type==="STOP"?STOP_TEXT:type==="START"?START_TEXT:"");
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
        owner_recipient:receipt.data.to===TEST_PHONE,sender_matched:receipt.data.from===SMS_SENDER_PHONE});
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
        (job.provider_id?job.provider_id===m.sid:Math.abs(Date.parse(m.date_created)-timestamp)<120000&&m.body===smsText("welcome","Doug")));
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
    if(action!=="work")return json({error:"Unknown action"},404);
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
    for(const job of jobs){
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
      const next=ownerTest?now:deliveryWindow(now,zone);
      if(next===null||next>now){
        await rpc("prephub_sms_defer",{p_id:job.id,p_due:next===null?new Date(now+30*60000).toISOString():new Date(next).toISOString(),p_reason:next===null?"Recipient time zone unverified":"Recipient quiet hours"});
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
          await rpc("prephub_owner_cohort_journey_cap_exempt",{p_lead:job.lead_id,p_channel:"sms",p_job:job.id})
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
          if(Number.isInteger(details.score)&&details.score>=0&&details.score<100){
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
    }
    return json({ok:true,claimed:jobs.length});
  }catch(error){
    console.error("PREPHUB SMS processing failed",error instanceof Error?error.message:"unknown");
    return json({error:"Processing failed"},500);
  }
});
