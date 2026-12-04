import {renderDpaReadinessEmail,renderDpaReadinessSms} from "../../../manager/dpa-readiness-templates.mjs";
import {emailActivity} from "../_shared/prephub-email-activity.ts";
import {prephubEntry} from "../_shared/prephub-entry.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { brandPrepHub, nurtureLeadContext, renderNurtureEmail, templateKey } from "../../../manager/nurture-templates.mjs";
import { callGuard, callZone, plan, readinessJourneySteps } from "./policy.mjs";
import { deliveryWindow, localZone } from "../prephub-sms/policy.mjs";
import { nextPrepHubWebinar, webinarLabel } from "../../../manager/prephub-webinar-schedule.mjs";
import { signedOptOut } from "../_shared/webinar-email.ts";
import { MONTHLY_PHOTO, monthlyInvite } from "../_shared/prephub-monthly-live.ts";
import { renderLivePiece, liveText } from "../../../webinar/prephub-live/templates.mjs";

const SITE = "https://www.dpahelpcenter.com";
const DB_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(DB_URL,SERVICE_KEY,{auth:{persistSession:false}});
const cors = {"Access-Control-Allow-Origin": SITE,"Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Cache-Control":"no-store"};
const json = (data: unknown,status=200) => Response.json(data,{status,headers:cors});
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const iso = (t=Date.now()) => new Date(t).toISOString();
function check<T>(result: {data:T;error:any}) {
  if (result.error) throw Error(result.error.message || "Database operation failed");
  return result.data;
}
function phoneNumber(input: unknown) {
  const digits=String(input||"").replace(/\D/g,"");
  return digits.length===10?"+1"+digits:/^1\d{10}$/.test(digits)?"+"+digits:"";
}
async function blockedEmail(client:any,email:string) {
  return !!check(await client.from("prephub_email_suppressions").select("email").eq("email",email.trim().toLowerCase()).maybeSingle());
}
async function marketingDetails(client:any,email:string,key:string) {
  const publisher=check(await client.from("prephub_publisher_settings").select("business_name,mailing_address").eq("id",true).single());
  if(!publisher.mailing_address?.trim())throw Error("Marketing publisher mailing address is missing");
  const unsubscribe=new URL(DB_URL+"/functions/v1/webinar-public");
  unsubscribe.search=new URLSearchParams({action:"unsubscribe",email:email.trim().toLowerCase(),sig:await signedOptOut(email.trim().toLowerCase(),key)}).toString();
  return {from:brandPrepHub(Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>"),
    unsubscribe:unsubscribe.href,
    business:publisher.business_name,address:publisher.mailing_address};
}
function same(a: string,b: string) {
  let bad=a.length^b.length;
  for(let i=0;i<Math.max(a.length,b.length);i++) bad|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);
  return bad===0;
}
function safeInstagram(value: unknown) {
  try { const link=new URL(String(value));return link.protocol==="https:"&&link.hostname==="www.instagram.com"&&/^\/(?:p|reel)\/[a-zA-Z0-9_-]+\/?$/.test(link.pathname)?link.href:null; } catch {return null;}
}
function marketingOptIn(lead: any) {
  const c=lead.assessment?.marketing_email_consent;
  return c?.opted_in===true && c.version==="2026-12-02" && c.email===String(lead.email||"").trim().toLowerCase() && Number.isFinite(Date.parse(c.recorded_at));
}
function emailAllowed(lead:any,step:string,activeEmailEligible:boolean) {
  if (!activeEmailEligible) return false;
  if (!step.startsWith("webinar-live-")) return true;
  // Registration is also checked at dispatch. This exception is only for the
  // requested live event reminders, not general nurture or marketing.
  const instagram=lead.assessment?.manychat;
  const requestedLive = instagram?.live_email===String(lead.email||"").trim().toLowerCase()
    && Number.isFinite(Date.parse(instagram.live_requested_at));
  return marketingOptIn(lead) || requestedLive && /^webinar-live-(?:1d|1h)-/.test(step);
}
function voiceConsent(lead: any) {
  const c=lead.assessment?.voice_consent;
  return c?.requested===true && c.disclosure_version==="2026-12-01" && c.capture_method==="optional_web_checkbox"
    && Boolean(phoneNumber(lead.phone)) && phoneNumber(lead.phone)===phoneNumber(c.phone) && Number.isFinite(Date.parse(c.received_at));
}
function smsConsent(lead: any) {
  const c=lead.assessment?.sms_consent;
  return c?.opted_in===true && c.disclosure_version==="2026-12-01" && c.capture_method==="optional_web_checkbox"
    && Boolean(phoneNumber(lead.phone)) && phoneNumber(lead.phone)===phoneNumber(c.phone) && Number.isFinite(Date.parse(c.received_at));
}
function describe(row: any, state: any, tasks: any[]) {
  const score=Number(row.current_readiness_score)||0;
  const activity=[row.claimed_at,row.last_seen_at,row.section_completed_at].filter(Boolean).sort().at(-1);
  const track=row.nurture_track;
  const stage=track==="dpa"?(row.app_started?"applied":"ready"):activity?"engaged":"new";
  const history=tasks.filter(t=>t.channel==="email"&&t.status==="sent");
  const section=row.next_section||"documents";
  return {stage,track,dpaEnteredAt:row.dpa_entered_at,score,section,state:String(row.nurture_state||row.assessment?.state||"").toUpperCase(),zip:row.zip,
    createdAt:row.created_at, legacyAt:state?.legacy_at, applicationAt:row.operation_updated_at,
    readyAt:row.section_completed_at||row.claimed_at, archived:!!(row.archived_at||row.deleted_at||row.purging_at||row.assessment?.manychat?.is_test),
    watchedAt:row.watched_at,sectionCompletedAt:row.section_completed_at,lastActivity:activity,progressKey:[row.section_completed_at||"start",section,score].join("-"),
    creditRequestAt:row.credit_plan_request?.status==="follow_up_needed"?row.credit_plan_request.requested_at:null,
    handedOff:!!state?.transfer_count,voiceAllowed:voiceConsent(row)&&!row.call_paused,stopReason:state?.stop_reason,
    welcomeBackSentAt:history.find(t=>t.step_key==="welcome-back")?.updated_at};
}
async function config() {return check(await db.from("prephub_autopilot_settings").select("*").eq("id",true).single());}

const journeyStage = (key: string) => /^dpa-journey-(ready|watched|unwatched|day2|day5|submitted)(?:-sms)?$/.exec(key)?.[1];

function usesReadinessJourney(row: any, settings: any) {
  const entered = Date.parse(row.dpa_entered_at);
  const cutoff = Date.parse(settings.readiness_journey_start_at);
  return row.nurture_track === "dpa" && Number.isFinite(cutoff) && entered >= cutoff;
}

async function readinessJourney(row: any, settings: any) {
  if (!usesReadinessJourney(row,settings)) return null;
  if (!settings.dpa_webinar) throw Error("DPA workshop is not configured");
  const facts = check(await db.rpc("prephub_readiness_progress",{p_leads:[row.id]}))[0];
  if (!facts) return null;
  return {readyAt:facts.ready_at,watchedAt:facts.watched_at,watchPercent:facts.watch_percent,
    openedAt:facts.opened_at,submittedAt:facts.submitted_at};
}

async function updatePlan(row: any, settings: any, now: number) {
  const [state, old, calls, watched, activeEmailEligible] = await Promise.all([
    db.from("prephub_autopilot_leads").select("*").eq("lead_id",row.id).maybeSingle(),
    db.from("prephub_autopilot_jobs").select("step_key,channel,status,updated_at").eq("lead_id",row.id),
    db.from("daisy_crm_actions").select("created_at,executed_at,result,status").eq("lead_id",row.id).eq("kind","call")
      .in("status",["executing","submitted","completed","needs_review"]).order("created_at",{ascending:false}),
    db.from("prephub_autopilot_video_links").select("slot").eq("lead_id",row.id).not("half_at","is",null),
    db.rpc("prephub_audit_consent_email_allowed",{p_lead:row.id})
  ].map(async q=>check(await q)));
  const lead = {...describe(row,state,old),journey:null as Awaited<ReturnType<typeof readinessJourney>>};
  const phone=phoneNumber(row.phone);
  lead.voiceAllowed=!!phone&&check(await db.rpc("prephub_audit_can_call",{p_lead:row.id,p_phone:phone}))===true;
  const stop=calls.find(c=>c.result?.stop_calls||/^(?:stop|not interested|wrong number|opt out|do not call)$/i.test(String(c.result?.outcome||"").replaceAll("_"," ")));
  if(stop) lead.stopReason=String(stop.result?.outcome||"stop requested").slice(0,100);
  const latestCall=calls[0];
  const scheduleNextEmail=settings.enabled&&activeEmailEligible===true&&marketingOptIn(row)&&
    !lead.voiceAllowed&&!smsConsent(row);
  if (!lead.archived) lead.journey = await readinessJourney(row,settings);
  const work=lead.archived?[]:plan(lead,now,{scheduleNextEmail});
  const planned=work.filter(j=>j.channel==="task"||j.channel==="call"&&lead.voiceAllowed&&!lead.stopReason||
    j.channel==="email"&&emailAllowed(row,j.key,activeEmailEligible===true)&&!row.email_paused||j.channel==="sms"&&smsConsent(row));
  const next=planned.find(job=>!old.some(t=>t.step_key===job.key&&["sent","submitted","canceled","needs_review"].includes(t.status)));
  check(await db.from("prephub_autopilot_leads").upsert({
    lead_id:row.id,stage:lead.stage,stop_reason:lead.stopReason||null,last_prephub_activity_at:lead.lastActivity||null,
    last_call_at:latestCall?.executed_at||latestCall?.created_at||null,last_call_outcome:latestCall?.result?.outcome||latestCall?.result?.call_status||null,
    call_attempts_total:calls.length,call_attempts_14d:calls.filter(c=>Date.parse(c.executed_at||c.created_at)>=now-14*86400000).length,
    next_action_at:next?.due||null,next_action_type:next?.channel==="task"?null:next?.channel==="sms"?"text":next?.channel||null,
    callback_requested_at:row.callback_requested_at,
    videos_watched:[...(row.watched_at?["intro"]:[]),...watched.map(x=>x.slot)]
  },{onConflict:"lead_id"}));
  let moved = db.from("prephub_autopilot_jobs").update({status:"canceled",detail:"No longer in stage",updated_at:iso()})
    .eq("lead_id",row.id).neq("stage",lead.stage).eq("status","pending")
    .not("step_key","like",lead.track==="dpa"&&lead.stage==="applied"?"dpa-welcome":"webinar-live-%");
  if (lead.journey) moved = moved.not("step_key","like","dpa-journey-%");
  check(await moved);
  if(lead.track==="dpa")check(await db.from("prephub_autopilot_jobs").update({status:"canceled",detail:"Lead moved to DPA",updated_at:iso()})
    .eq("lead_id",row.id).like("step_key","webinar-live-%").eq("status","pending"));
  const fresh=planned.filter(job=>!old.some(t=>t.step_key===job.key));
  if(fresh.length) check(await db.from("prephub_autopilot_jobs").upsert(fresh.map(j=>({
    lead_id:row.id,step_key:j.key,stage:lead.stage,channel:j.channel,video_slot:j.video,
    script_number:j.script||null,call_note:j.callNote||null,voicemail:!!j.voicemail,alternate:!!j.alternate,
    due_at:j.due,expires_at:j.expires?iso(j.expires):null
  })),{onConflict:"lead_id,step_key",ignoreDuplicates:true}));
}

async function videoLink(lead:any, slot:string, settings:any, useTrackedWebinar=false) {
  const uploaded=useTrackedWebinar?null:check(await db.from("prephub_autopilot_videos").select("object_path").eq("slot",slot).maybeSingle());
  let destination=useTrackedWebinar?null:safeInstagram(settings[slot]);
  if(!uploaded?.object_path&&!destination) {
    const webinar=slot==="dpa_webinar"?settings.dpa_webinar:settings.intro_webinar;
    if(!webinar) throw Error(slot==="dpa_webinar"?"DPA webinar is not configured":"Intro webinar is not configured");
    const token=check(await db.rpc("prephub_autopilot_webinar_link",{p_webinar:webinar,p_lead:lead.id}));
    if(!token) throw Error("Configured webinar is unavailable");
    destination=`${SITE}/webinar/${webinar}#room=${encodeURIComponent(token)}`;
  }
  const inserted=check(await db.from("prephub_autopilot_video_links").upsert({
    lead_id:lead.id,slot,destination,object_path:uploaded?.object_path||null
  },{onConflict:"lead_id,slot"}).select("id").single());
  return `${SITE}/prephub/video.html#${inserted.id}`;
}

function recipientInTrack(lead:any,job:any,state:any,settings:any) {
  if(lead.archived_at||lead.deleted_at||lead.purging_at||lead.assessment?.manychat?.is_test)return false;
  if(job.step_key.startsWith("webinar-live-"))return lead.nurture_track==="prephub"
    && Date.parse(job.expires_at)>Date.now();
  if(usesReadinessJourney(lead,settings)) return Boolean(journeyStage(job.step_key));
  if(journeyStage(job.step_key)) return false;
  if(job.step_key==="dpa-welcome")return lead.nurture_track==="dpa";
  if(job.step_key==="day-2"&&lead.watched_at)return false;
  return describe(lead,state,[]).stage===job.stage;
}

async function liveRoomLink(settings:any) {
  const webinar=settings.intro_webinar;
  if(!webinar)throw Error("PREPHUB webinar is not configured");
  const room=check(await db.from("webinar_live_rooms").select("invite_key").eq("webinar_id",webinar).maybeSingle());
  if(!room?.invite_key)throw Error("PREPHUB live room is not configured");
  return `${SITE}/webinar/live/?id=${encodeURIComponent(webinar)}#invite=${encodeURIComponent(room.invite_key)}`;
}

function configuredSms() {
  const account=Deno.env.get("TWILIO_ACCOUNT_SID"),token=Deno.env.get("TWILIO_AUTH_TOKEN");
  const service=Deno.env.get("PREPHUB_TWILIO_MESSAGING_SERVICE_SID");
  if(!account||!token||!service||Deno.env.get("PREPHUB_TWILIO_STOP_CONFIGURED")!=="true")return null;
  return {account,token,service};
}

async function monthlyRegistration(leadId:string,webinarId:string,event:number) {
  return check(await db.from("webinar_registrations").select("id,phone,tracking,attended_at")
    .eq("lead_id",leadId).eq("webinar_id",webinarId).eq("source","prephub-live")
    .eq("session_at",iso(event)).limit(1).maybeSingle());
}

async function sendWebinarSms(job:any,lead:any,settings:any,state:any) {
  const provider=configuredSms();
  if(!provider||!settings.sms_released||!job.step_key.startsWith("webinar-live-")) {
    await finish(job,"pending","SMS release pending");return;
  }
  const link=await liveRoomLink(settings);
  const [current,recipient]=await Promise.all([config(),db.from("prephub_autopilot_snapshot").select("*").eq("id",job.lead_id).single().then(check)]);
  if(!current.enabled||current.paused||!current.sms_released||current.pilot_lead_id&&current.pilot_lead_id!==job.lead_id) {
    await finish(job,"pending","Autopilot paused or SMS release pending");return;
  }
  const to=phoneNumber(recipient.phone);
  const permissions=check(await db.rpc("prephub_outreach_access",{p_phone:recipient.phone,p_channel:"sms"}));
  if(!recipientInTrack(recipient,job,state,current)||recipient.call_paused||!smsConsent(recipient)||permissions!==true||!to) {
    await finish(job,"canceled","No current SMS permission or lead moved");return;
  }
  const reminder=job.step_key.match(/^webinar-live-(1d|1h|confirmed|start)-/)?.[1];
  const event=nextPrepHubWebinar(Date.now()-(reminder==="start"?36*3600000:0));
  const registration=await monthlyRegistration(lead.id,current.intro_webinar,event);
  if(!reminder||!registration?.tracking?.webinar_sms_opt_in||phoneNumber(registration.phone)!==to) {
    await finish(job,"canceled","No monthly webinar registration with text consent");return;
  }
  const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${provider.account}/Messages.json`,{
    method:"POST",signal:AbortSignal.timeout(10000),headers:{Authorization:"Basic "+btoa(provider.account+":"+provider.token)},
    body:new URLSearchParams({To:to,MessagingServiceSid:provider.service,
      Body:liveText(reminder,event,link,"")})
  });
  const receipt=await response.json();
  if(receipt.code===21610){
    check(await db.rpc("prephub_stop_phone",{p_phone:recipient.phone,p_source:"twilio_21610"}));
    await finish(job,"canceled","Twilio reports STOP");return;
  }
  if(!response.ok||!receipt.sid)throw Error("Twilio acceptance unconfirmed");
  await finish(job,"sent",null,receipt.sid);
  check(await db.from("lead_communications").insert({lead_id:lead.id,channel:"sms",direction:"outbound",provider:"twilio",
    template_key:"prephub_autopilot_"+job.step_key,subject:"Monthly PREPHUB webinar reminder",status:"sent",
    provider_message_id:receipt.sid,metadata:{autopilot_job:job.id}}));
}

async function deferReadinessSms(job:any, detail:string, available = Date.now() + 60 * 60000) {
  check(await db.from("prephub_autopilot_jobs").update({
    status:"pending",due_at:iso(available),detail,updated_at:iso()
  }).eq("id",job.id).eq("status","working"));
}

async function readinessSmsProvider() {
  const configuration = check(await db.rpc("prephub_sms_config"));
  const account = (configuration?.account || Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim();
  const token = Deno.env.get("TWILIO_AUTH_TOKEN")?.trim();
  const service = (Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || configuration?.service || "").trim();
  if (!/^AC[0-9a-f]{32}$/i.test(account) || !token || !/^MG[0-9a-f]{32}$/i.test(service)) return null;
  return {account,token,service};
}

async function sendReadinessSms(job:any, step:string) {
  const [settings,lead] = await Promise.all([
    config(), db.from("prephub_autopilot_snapshot").select("*").eq("id",job.lead_id).single().then(check)
  ]);
  if (!settings.enabled || settings.paused ||
      settings.pilot_lead_id && settings.pilot_lead_id !== job.lead_id) {
    await deferReadinessSms(job,"Autopilot paused or SMS release pending");
    return;
  }
  const phone = phoneNumber(lead.phone);
  const facts = await readinessJourney(lead,settings);
  if (!phone || !smsConsent(lead) || !facts || !readinessJourneySteps(facts,Date.now()).some(([stage])=>stage===step)) {
    await finish(job,"canceled","Readiness stage or SMS consent changed");
    return;
  }
  const zone = localZone({phone,zip:lead.zip,state:lead.nurture_state,timezone:lead.assessment?.timezone});
  const now = Date.now();
  const window = deliveryWindow(now,zone);
  if (window === null || window > now) {
    await deferReadinessSms(job,window===null?"Recipient time zone unverified":"Recipient quiet hours",window ?? now + 60 * 60000);
    return;
  }
  const provider = await readinessSmsProvider();
  if (!provider) {
    await deferReadinessSms(job,"PREPHUB Messaging Service is unavailable");
    return;
  }
  const workshop = job.video_slot ? await videoLink(lead,job.video_slot,settings,true) : "";
  const appSteps = ["ready","watched","day2","day5"];
  let application = "";
  if (appSteps.includes(step)) {
    const entry = new URL(await prephubEntry(db,lead.id,"application"));
    const ref = check(await db.rpc("prephub_issue_application_ref",{p_lead:lead.id}));
    if (ref) entry.searchParams.set("ref",ref);
    application = entry.href;
  }
  if ((job.video_slot && !workshop) || (appSteps.includes(step) && !application)) throw Error("Readiness text link is missing");
  const body = renderDpaReadinessSms(step,{firstName:lead.first_name,workshopUrl:workshop,applicationUrl:application});
  if (check(await db.rpc("prephub_access_priority_pending",{p_lead:lead.id}))) {
    await deferReadinessSms(job,"Priority one-tap access email is pending");
    return;
  }
  const permission = check(await db.rpc("prephub_readiness_sms_reserve",{
    p_job:job.id,p_phone:phone
  }));
  if (permission !== "reserved") {
    if (permission === "hold") await deferReadinessSms(job,"SMS cadence or cross-channel contact cap");
    else await finish(job,"canceled","Current SMS permission unavailable");
    return;
  }
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${provider.account}/Messages.json`,{
    method:"POST",signal:AbortSignal.timeout(10000),
    headers:{Authorization:"Basic "+btoa(provider.account+":"+provider.token)},
    body:new URLSearchParams({
      To:phone,MessagingServiceSid:provider.service,Body:body,
      StatusCallback:DB_URL+"/functions/v1/prephub-sms?action=delivery"
    })
  });
  const receipt = await response.json();
  if (receipt.code === 21610) {
    check(await db.rpc("prephub_stop_phone",{p_phone:phone,p_source:"twilio_21610"}));
    await finish(job,"canceled","Twilio reports STOP");
    return;
  }
  if (!response.ok || !/^SM[0-9a-f]{32}$/i.test(receipt.sid || "")) throw Error("Twilio acceptance unconfirmed");
  // Use the existing receipt table and status callback for timeline delivery.
  check(await db.from("lead_communications").insert({
    id:job.id,lead_id:lead.id,channel:"sms",direction:"outbound",provider:"twilio",
    template_key:"prephub_sms_dpa_journey_"+step,subject:"DPA readiness journey SMS",status:"sent",
    provider_message_id:receipt.sid,metadata:{autopilot_job:job.id,watch_percent:facts.watchPercent,test:lead.assessment?.test_cohort?.is_test===true}
  }));
  await finish(job,"sent",null,receipt.sid);
}

async function finish(job:any,status:string,detail:string|null=null,provider:string|null=null) {
  check(await db.from("prephub_autopilot_jobs").update({
    status,detail,provider_id:provider,updated_at:iso()
  }).eq("id",job.id).eq("status","working"));
}
const CALL_PROVIDER="https://helux-ai-workforce.onrender.com/api/v1/manager";
const CALL_RESULT=DB_URL+"/functions/v1/manager-daisy-call-result";
async function callReadiness() {
  const key=Deno.env.get("HELUX_API_KEY");
  if(!key)return {ready:false,reason:"Helux credentials are unavailable"};
  const response=await fetch(CALL_PROVIDER+"/capabilities",{headers:{"x-helux-key":key},signal:AbortSignal.timeout(12000)});
  if(!response.ok)return {ready:false,reason:"Daisy rejected the provider health check"};
  const provider=await response.json();
  const settings=check(await db.from("daisy_caller_settings").select("version,settings").eq("id",true).single());
  if(!provider.outbound_enabled||!provider.configured||!provider.dynamic_calls||!provider.live_call_transcript||
      !provider.managed_caller_settings||!provider.exact_script_text||settings.settings?.recording_mode==="off")
    return {ready:false,reason:"Dialing, transcripts, or recording is unavailable"};
  return {ready:true,settings};
}

async function deferCall(job:any,detail:string) {
  const next=Date.now()+10*60000;
  if(job.expires_at&&Date.parse(job.expires_at)<=next){await finish(job,"canceled",detail);return;}
  check(await db.from("prephub_autopilot_jobs").update({status:"pending",due_at:iso(next),detail,updated_at:iso()})
    .eq("id",job.id).eq("status","working"));
}

async function dispatchCall(job:any,lead:any,state:any) {
  const recipient=describe(lead,state,[]);
  const phone=phoneNumber(lead.phone);
  const instagramWelcome=job.step_key==="manychat-welcome-call";
  const permitted=async()=>check(await db.rpc("prephub_audit_can_call",{p_lead:lead.id,p_phone:phone}))===true;
  recipient.voiceAllowed=!!phone&&await permitted();
  if(!phone||["+16892828783","+13055189384"].includes(phone)||!recipient.voiceAllowed||recipient.stopReason){
    await finish(job,"canceled","Consent, DNC, or test-recipient restriction");return;
  }
  const attempts=check(await db.from("daisy_crm_actions").select("executed_at,result").eq("lead_id",lead.id).eq("kind","call")
    .not("executed_at","is",null).in("status",["executing","submitted","completed","needs_review","failed"]));
  if(attempts.some(a=>a.result?.stop_calls||["stop","do_not_call","wrong_number","not_interested","opted_out"].includes(a.result?.outcome))){
    await finish(job,"canceled","Do not call");return;
  }
  const guard=callGuard(recipient,attempts.map(a=>a.executed_at),Date.now(),job.alternate);
  if(guard){
    if(guard==="consent_or_stop")await finish(job,"canceled",guard);
    else await deferCall(job,guard);
    return;
  }
  const ready=await callReadiness();
  if(!ready.ready){await deferCall(job,ready.reason);return;}
  const saved=check(await db.from("daisy_call_scripts").select("id,version,script_number,content").eq("script_number",job.script_number)
    .eq("direction","outbound").is("archived_at",null).is("deleted_at",null).single());
  if(!saved?.content?.objective||!saved.content.opening||!Array.isArray(saved.content.key_points)||!saved.content.key_points.length){
    await finish(job,"needs_review","Approved call script is incomplete");return;
  }
  const script={...saved.content,recording_requested:true};
  const jobZone=callZone(recipient.state,recipient.zip);
  const zones=jobZone==="Florida/Conservative"?["America/New_York","America/Chicago"]:[jobZone];
  const callerSettings=instagramWelcome
    ? {...ready.settings,settings:{...ready.settings.settings,script_delivery:"verbatim"}}
    : ready.settings;
  const configPayload={script_id:saved.id,script_version:saved.version,call_mode:"prephub_followup",caller_settings:callerSettings};
  // Recheck the holiday and local window immediately before reserving the provider action.
  if(callGuard(recipient,attempts.map(a=>a.executed_at),Date.now(),job.alternate)){await deferCall(job,"Calling window or cadence changed");return;}
  if(!check(await db.rpc("prephub_engagement_reserve_touch",{p_lead:lead.id,p_channel:"call",p_action:job.id}))){
    await deferCall(job,"Another outreach channel was used in the last 24 hours");
    return;
  }
  const reservation=check(await db.rpc("prephub_autopilot_reserve_call",{p_job:job.id,p_phone:phone,p_payload:configPayload,p_zones:zones}));
  if(!reservation.reserved){
    if(["permission_or_stage","do_not_call","unknown_timezone"].includes(reservation.reason))await finish(job,"canceled",reservation.reason);
    else if(reservation.reason==="already_reserved")await finish(job,"needs_review","Existing provider reservation; reconcile before any retry");
    else await deferCall(job,reservation.reason);
    return;
  }

  const final=await config();
  if(final.paused||!final.calls_released||final.pilot_lead_id&&final.pilot_lead_id!==lead.id||
    !await permitted()) {
    check(await db.from("daisy_crm_actions").update({status:"cancelled",result:{call_status:"canceled",summary:"Paused or permission revoked before dialing"}}).eq("id",job.id).eq("status","executing"));
    await finish(job,"canceled","Paused or permission revoked before dialing");return;
  }
  try{
    const response=await fetch(CALL_PROVIDER+"/calls",{
      method:"POST",headers:{"Content-Type":"application/json","x-helux-key":Deno.env.get("HELUX_API_KEY")!},signal:AbortSignal.timeout(25000),
      body:JSON.stringify({action_id:job.id,lead_id:lead.lead_id,first_name:lead.first_name,phone,state:recipient.state,
        owner_authorized:true,permission_verified:true,authorization_source:"approved_prephub_autopilot",requested_by:reservation.owner,
        call_mode:"prephub_followup",caller_settings:callerSettings,callback_url:CALL_RESULT,
        preparation_context:{intake:{state:recipient.state,zip:lead.zip},self_audit:{reason:job.call_note||null,section:recipient.section},timezone:zones.length===1?zones[0]:"America/New_York"},
        script_sources:[{id:saved.id,version:saved.version,script_number:saved.script_number}],script
      })
    });
    const result=await response.json();
    if(!response.ok||!/^CA[0-9a-f]{32}$/i.test(result.call_sid||""))throw Error("Provider acceptance was not confirmed");
    check(await db.from("daisy_crm_actions").update({status:"submitted",provider_id:result.call_sid,
      result:{call_status:result.status||"queued",summary:"Awaiting Daisy call result"},updated_at:iso()}).eq("id",job.id).eq("status","executing"));
    await finish(job,"submitted",null,result.call_sid);
  }catch{
    check(await db.from("daisy_crm_actions").update({status:"needs_review",
      result:{call_status:"unconfirmed",summary:"Check Daisy provider before any retry"},updated_at:iso()}).eq("id",job.id).eq("status","executing"));
    await finish(job,"needs_review","Provider acceptance unconfirmed; do not redial");
  }
}

async function dispatch(job:any) {
  const [settings, lead, state]=await Promise.all([
    config(),db.from("prephub_autopilot_snapshot").select("*").eq("id",job.lead_id).single().then(check),
    db.from("prephub_autopilot_leads").select("*").eq("lead_id",job.lead_id).single().then(check)
  ]);
  if(settings.paused||!(job.channel==="call"?settings.calls_released:settings.enabled)||settings.pilot_lead_id&&settings.pilot_lead_id!==job.lead_id) {
    await finish(job,"pending","Autopilot paused");
    return;
  }
  if(!recipientInTrack(lead,job,state,settings)) {
    await finish(job,"canceled","Lead moved or was archived");
    return;
  }
  if(job.channel==="task") {
    await finish(job,"blocked","Doug credit repair follow-up");
    return;
  }
  if(job.channel==="call") {
    await dispatchCall(job,lead,state);
    return;
  }
  const buildup=job.step_key.match(/^webinar-live-build-(28d|21d|14d|7d)-/)?.[1];
  const reminder=job.step_key.startsWith("webinar-live-")&&!buildup;
  const dpaStep = journeyStage(job.step_key);
  if (job.channel==="sms") {
    if (dpaStep) await sendReadinessSms(job,dpaStep);
    else await sendWebinarSms(job,lead,settings,state);
    return;
  }
  if (dpaStep) {
    const journey = await readinessJourney(lead,settings);
    if (!journey || !readinessJourneySteps(journey,Date.now()).some(([step]) => step === dpaStep)) {
      await finish(job,"canceled","Readiness journey has moved to another step");
      return;
    }
  }
  if(["welcome","dpa-welcome","dpa-journey-ready"].includes(job.step_key)) {
    const templates=job.step_key==="welcome"?["prephub_intake_welcome","prephub_manychat_welcome"]:["prephub_intake_dpa_welcome"];
    const receipt=check(await db.from("lead_communications").select("provider_message_id")
      .eq("lead_id",lead.id).in("template_key",templates)
      .not("provider_message_id","is",null).in("status",["sent","delivered","opened","clicked"]).limit(1).maybeSingle());
    if(receipt) { await finish(job,"sent","Intake already sent this welcome",receipt.provider_message_id);return; }
  }
  if(!emailAllowed(lead,job.step_key,check(await db.rpc("prephub_audit_consent_email_allowed",{p_lead:lead.id}))===true)||await blockedEmail(db,lead.email)) {
    await finish(job,"canceled","No current email permission");
    return;
  }
  const event=nextPrepHubWebinar();
  if(buildup||reminder) {
    const reserved=await monthlyRegistration(lead.id,settings.intro_webinar,event);
    if(buildup?!!reserved:!reserved) {
      await finish(job,"canceled",buildup?"Already registered":"No registration for this month's event");return;
    }
  }
  const video=reminder ? await liveRoomLink(settings) : !buildup&&job.video_slot
    ? await videoLink(lead,job.video_slot,settings,Boolean(dpaStep)) : "";
  const details=await marketingDetails(db,lead.email,SERVICE_KEY);
  const api=Deno.env.get("RESEND_API_KEY");
  if(!api) throw Error("Email provider unavailable");
  const current=await config();
  if(!current.enabled||current.paused||current.pilot_lead_id&&current.pilot_lead_id!==job.lead_id||await blockedEmail(db,lead.email)) {
    await finish(job,"pending","Autopilot paused or recipient suppressed");
    return;
  }
  const tracking=await emailActivity(db,lead.id);
  const login=lead.nurture_track==="dpa"?"":tracking.link(await prephubEntry(db,lead.id));
  const key=templateKey(job.step_key);
  const override=check(await db.from("prephub_autopilot_copy").select("subject,preheader,body").eq("step_key",key).maybeSingle());
  const [finalSettings,recipient]=await Promise.all([
    config(),db.from("prephub_autopilot_snapshot").select("*").eq("id",job.lead_id).single().then(check)
  ]);
  if(!finalSettings.enabled||finalSettings.paused||finalSettings.pilot_lead_id&&finalSettings.pilot_lead_id!==job.lead_id) {
    await finish(job,"pending","Autopilot paused");
    return;
  }
  if(!recipientInTrack(recipient,job,state,finalSettings)||recipient.email!==lead.email||
    !emailAllowed(recipient,job.step_key,check(await db.rpc("prephub_audit_consent_email_allowed",{p_lead:recipient.id}))===true)||
    await blockedEmail(db,recipient.email)) {
    await finish(job,"canceled","Lead stage or email permission changed");
    return;
  }
  const register=buildup?SITE+"/webinar/prephub-live/#invite="+encodeURIComponent(await monthlyInvite(recipient.id,event,SERVICE_KEY)):"";
  const applicationRef=recipient.nurture_track==="dpa" && dpaStep!=="submitted"?
    check(await db.rpc("prephub_issue_application_ref",{p_lead:recipient.id})):null;
  let applicationURL: string|undefined;
  if(applicationRef){
    const oneTap=new URL(await prephubEntry(db,recipient.id,"application"));
    oneTap.searchParams.set("ref",applicationRef);
    applicationURL=tracking.link(oneTap.href);
  }
  const finalJourney = dpaStep ? await readinessJourney(recipient,finalSettings) : null;
  if (dpaStep) {
    if (!finalJourney || !readinessJourneySteps(finalJourney,Date.now()).some(([step]) => step === dpaStep)) {
      await finish(job,"canceled","Readiness journey changed before delivery");
      return;
    }
  }
  const {subject,html}=dpaStep ? renderDpaReadinessEmail(dpaStep,{
    ...details,firstName:recipient.first_name,workshopUrl:video,applicationUrl:applicationURL,
    unsubscribeUrl:details.unsubscribe
  }) : buildup ? renderLivePiece(buildup,{event,first:recipient.first_name,state:recipient.nurture_state,
    register,unsubscribe:details.unsubscribe,photo:MONTHLY_PHOTO}) : renderNurtureEmail(key,{
    ...details,...nurtureLeadContext(recipient),stage:job.stage,login,video,applicationURL,webinarDate:reminder?webinarLabel(nextPrepHubWebinar()):""
  },override||{});
  if(check(await db.rpc("prephub_access_priority_pending",{p_lead:recipient.id}))){
    await deferCall(job,"Priority one-tap access email is pending");
    return;
  }
  if(!check(await db.rpc("prephub_engagement_reserve_touch",{p_lead:recipient.id,p_channel:"email",p_action:job.id}))){
    await deferCall(job,"Another outreach channel was used in the last 24 hours");
    return;
  }
  const response=await fetch("https://api.resend.com/emails",{
    method:"POST",signal:AbortSignal.timeout(10000),
    headers:{Authorization:"Bearer "+api,"Content-Type":"application/json","Idempotency-Key":"prephub-autopilot-"+job.id},
    body:JSON.stringify({from:details.from,to:[lead.email],reply_to:"info@dpahelpcenter.com",subject,
      html:tracking.html(html),
      headers:{"List-Unsubscribe":`<${details.unsubscribe}>`,"List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}})
  });
  const receipt=await response.json();
  if(!response.ok||!receipt.id)throw Error("Email acceptance unconfirmed");
  await finish(job,"sent",null,receipt.id);
  check(await db.from("lead_communications").insert({lead_id:lead.id,channel:"email",direction:"outbound",
    provider:"resend",template_key:"prephub_autopilot_"+job.step_key,subject,status:"sent",provider_message_id:receipt.id,metadata:{autopilot_job:job.id,...(dpaStep ? {watch_percent:finalJourney?.watchPercent,test:lead.assessment?.test_cohort?.is_test===true} : {})}}));
  await tracking.bind(receipt.id);
  check(await db.from("prephub_autopilot_leads").update({last_video_sent:job.video_slot}).eq("lead_id",lead.id));
}

async function sweep() {
  const now=Date.now();
  const settings=await config();
  check(await db.from("prephub_autopilot_settings").update({last_heartbeat_at:iso(now)}).eq("id",true));
  if((!settings.enabled&&!settings.calls_released)||settings.paused)return {ok:true,dispatch:false};
  let query=db.from("prephub_autopilot_snapshot").select("*").is("archived_at",null).is("deleted_at",null).is("purging_at",null).order("id");
  if(settings.pilot_lead_id)query=query.eq("id",settings.pilot_lead_id);
  for(let page=0;;page++){
    const rows=check(await query.range(page*100,page*100+99));
    for(let i=0;i<rows.length;i+=8){
      const settled=await Promise.allSettled(rows.slice(i,i+8).map(row=>updatePlan(row,settings,now)));
      if(settled.some(x=>x.status==="rejected")) console.error("Autopilot lead planning did not complete for one or more rows");
    }
    if(rows.length<100)break;
  }
  const channels=settings.enabled?["email","task"]:[];
  if (settings.enabled&&((settings.sms_released&&configuredSms())||
      (settings.readiness_journey_start_at&&await readinessSmsProvider()))) channels.push("sms");
  const jobs=channels.length?check(await db.rpc("prephub_autopilot_claim",{p_channels:channels,p_limit:6})):[];
  if(settings.calls_released)jobs.push(...check(await db.rpc("prephub_autopilot_claim",{p_channels:["call"],p_limit:1})));
  await Promise.all(jobs.map(async (job:any)=>{
    try{await dispatch(job);}catch(error){
      const reason=error instanceof Error?error.message:"Unconfirmed provider acceptance";
      await finish(job,"needs_review",reason.slice(0,160));
    }
  }));
  return {ok:true,dispatch:true,claimed:jobs.length};
}

async function viewVideo(req:Request,url:URL) {
  const token=url.searchParams.get("token")||"";
  if(!uuid.test(token))return json({error:"Video link not found"},404);
  const link=check(await db.from("prephub_autopilot_video_links").select("*").eq("id",token).maybeSingle());
  if(!link)return json({error:"Video link not found"},404);
  if(req.method==="GET") {
    await db.from("prephub_autopilot_video_links").update({clicked_at:iso()}).eq("id",token).is("clicked_at",null);
    if(link.destination)return json({destination:link.destination});
    if(!link.object_path)return json({error:"Video unavailable"},404);
    const signed=check(await db.storage.from("prephub-nurture-videos").createSignedUrl(link.object_path,900));
    return json({video:signed.signedUrl});
  }
  if(!link.object_path)return json({ok:true});
  const body=await req.json();
  const seconds=Math.floor(Number(body.seconds)),duration=Math.ceil(Number(body.duration));
  if(!Number.isFinite(seconds)||seconds<0||duration<1||duration>86400)return json({error:"Invalid progress"},400);
  const bounded=Math.min(seconds,duration);
  if(bounded>link.max_seconds){
    const update:any={max_seconds:bounded};
    if(!link.half_at&&bounded>=duration/2)update.half_at=iso();
    if(!link.completed_at&&bounded>=duration-1)update.completed_at=iso();
    check(await db.from("prephub_autopilot_video_links").update(update).eq("id",token).lt("max_seconds",bounded));
  }
  return json({ok:true});
}

Deno.serve(async (req:Request)=>{
  const url=new URL(req.url);
  if(req.method==="OPTIONS")return new Response(null,{headers:cors});
  try {
    if(url.searchParams.get("action")==="video"&&["GET","POST"].includes(req.method))return await viewVideo(req,url);
    if(req.method!=="POST")return json({error:"POST required"},405);
    const secret=check(await db.rpc("prephub_autopilot_secret"));
    if(!secret||!same(req.headers.get("x-worker-secret")||"",secret))return json({error:"Unauthorized"},401);
    if(url.searchParams.get("action")==="call-readiness"){
      const verified=await callReadiness();
      return json({ready:verified.ready,reason:verified.reason||null});
    }
    return json(await sweep());
  }catch(error){console.error("PREPHUB Autopilot request failed",error instanceof Error?error.message:"Unknown");return json({error:"Autopilot unavailable"},503);}
});
