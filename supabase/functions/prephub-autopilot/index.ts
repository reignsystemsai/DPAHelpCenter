import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { renderNurtureEmail, templateKey, httpsUrl } from "../../../manager/nurture-templates.mjs";
import { plan } from "./policy.mjs";
import { signedOptOut } from "../_shared/webinar-email.ts";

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
  if(!publisher.mailing_address?.trim()||!Deno.env.get("PREPHUB_RESEND_WEBHOOK_SECRET"))throw Error("Marketing publisher or webhook is unconfigured");
  const unsubscribe=new URL(DB_URL+"/functions/v1/webinar-public");
  unsubscribe.search=new URLSearchParams({action:"unsubscribe",email:email.trim().toLowerCase(),sig:await signedOptOut(email.trim().toLowerCase(),key)}).toString();
  return {from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center PrepHub <ready@mail.dpahelpcenter.com>",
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
  const stage=row.app_started?"applied":activity&&score>=100?"ready":activity?"engaged":"new";
  const history=tasks.filter(t=>t.channel==="email"&&t.status==="sent");
  const section=row.next_section||"documents";
  return {stage,score,section,state:String(row.assessment?.state||"").toUpperCase(),zip:row.zip,
    createdAt:row.created_at, legacyAt:state?.legacy_at, applicationAt:row.operation_updated_at,
    readyAt:row.section_completed_at||row.claimed_at, archived:!!(row.archived_at||row.deleted_at||row.purging_at),
    watchedAt:row.watched_at,sectionCompletedAt:row.section_completed_at,lastActivity:activity,progressKey:[row.section_completed_at||"start",section,score].join("-"),
    creditRequestAt:row.credit_plan_request?.status==="follow_up_needed"?row.credit_plan_request.requested_at:null,
    handedOff:!!state?.transfer_count,voiceAllowed:voiceConsent(row)&&!row.call_paused,stopReason:state?.stop_reason,
    welcomeBackSentAt:history.find(t=>t.step_key==="welcome-back")?.updated_at};
}
async function config() {return check(await db.from("prephub_autopilot_settings").select("*").eq("id",true).single());}

async function updatePlan(row: any, settings: any, now: number) {
  const [state, old, calls, watched] = await Promise.all([
    db.from("prephub_autopilot_leads").select("*").eq("lead_id",row.id).maybeSingle(),
    db.from("prephub_autopilot_jobs").select("step_key,channel,status,updated_at").eq("lead_id",row.id),
    db.from("daisy_crm_actions").select("created_at,executed_at,result,status").eq("lead_id",row.id).eq("kind","call")
      .in("status",["executing","submitted","completed","needs_review"]).order("created_at",{ascending:false}),
    db.from("prephub_autopilot_video_links").select("slot").eq("lead_id",row.id).not("half_at","is",null)
  ].map(async q=>check(await q)));
  const lead=describe(row,state,old);
  const stop=calls.find(c=>c.result?.stop_calls||/^(?:stop|not interested|wrong number|opt out|do not call)$/i.test(String(c.result?.outcome||"").replaceAll("_"," ")));
  if(stop) lead.stopReason=String(stop.result?.outcome||"stop requested").slice(0,100);
  const latestCall=calls[0];
  const work=lead.archived?[]:plan(lead,now);
  const planned=work.filter(j=>j.channel==="task"||j.channel==="call"&&lead.voiceAllowed&&!lead.stopReason||
    j.channel==="email"&&marketingOptIn(row)&&!row.email_paused||j.channel==="sms"&&smsConsent(row));
  const next=planned.find(job=>!old.some(t=>t.step_key===job.key&&["sent","submitted","canceled","needs_review"].includes(t.status)));
  check(await db.from("prephub_autopilot_leads").upsert({
    lead_id:row.id,stage:lead.stage,stop_reason:lead.stopReason||null,last_prephub_activity_at:lead.lastActivity||null,
    last_call_at:latestCall?.executed_at||latestCall?.created_at||null,last_call_outcome:latestCall?.result?.outcome||latestCall?.result?.call_status||null,
    call_attempts_total:calls.length,call_attempts_14d:calls.filter(c=>Date.parse(c.executed_at||c.created_at)>=now-14*86400000).length,
    next_action_at:next?.due||null,next_action_type:next?.channel==="task"?null:next?.channel==="sms"?"text":next?.channel||null,
    callback_requested_at:row.callback_requested_at,
    videos_watched:[...(row.watched_at?["intro"]:[]),...watched.map(x=>x.slot)]
  },{onConflict:"lead_id"}));
  check(await db.from("prephub_autopilot_jobs").update({status:"canceled",detail:"No longer in stage",updated_at:iso()})
    .eq("lead_id",row.id).neq("stage",lead.stage).eq("status","pending"));
  const fresh=planned.filter(job=>!old.some(t=>t.step_key===job.key));
  if(fresh.length) check(await db.from("prephub_autopilot_jobs").upsert(fresh.map(j=>({
    lead_id:row.id,step_key:j.key,stage:lead.stage,channel:j.channel,video_slot:j.video,
    script_number:j.script||null,voicemail:!!j.voicemail,alternate:!!j.alternate,
    due_at:j.due,expires_at:j.expires?iso(j.expires):null
  })),{onConflict:"lead_id,step_key",ignoreDuplicates:true}));
}

async function videoLink(lead:any, slot:string, settings:any) {
  const uploaded=check(await db.from("prephub_autopilot_videos").select("object_path").eq("slot",slot).maybeSingle());
  let destination=safeInstagram(settings[slot]);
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

async function finish(job:any,status:string,detail:string|null=null,provider:string|null=null) {
  check(await db.from("prephub_autopilot_jobs").update({
    status,detail,provider_id:provider,updated_at:iso()
  }).eq("id",job.id).eq("status","working"));
}
async function dispatch(job:any) {
  const [settings, lead, state]=await Promise.all([
    config(),db.from("prephub_autopilot_snapshot").select("*").eq("id",job.lead_id).single().then(check),
    db.from("prephub_autopilot_leads").select("*").eq("lead_id",job.lead_id).single().then(check)
  ]);
  if(settings.paused||!settings.enabled||settings.pilot_lead_id&&settings.pilot_lead_id!==job.lead_id) {
    await finish(job,"pending","Autopilot paused");
    return;
  }
  if(lead.archived_at||lead.deleted_at||lead.purging_at||describe(lead,state,[]).stage!==job.stage) {
    await finish(job,"canceled","Lead moved or was archived");
    return;
  }
  if(job.channel==="task") {
    await finish(job,"blocked","Doug credit repair follow-up");
    return;
  }
  if(job.channel==="sms"||job.channel==="call") {
    // The release gates are not exposed to the Manager. Existing provider routes
    // need their own acceptance test before they can consume these jobs.
    await finish(job,"blocked","Provider dispatch has not been released");
    return;
  }
  if(!marketingOptIn(lead)||lead.email_paused||await blockedEmail(db,lead.email)) {
    await finish(job,"canceled","No current email permission");
    return;
  }
  const video=job.video_slot ? await videoLink(lead,job.video_slot,settings) : "";
  const details=await marketingDetails(db,lead.email,SERVICE_KEY);
  const api=Deno.env.get("RESEND_API_KEY");
  if(!api) throw Error("Email provider unavailable");
  const current=await config();
  if(!current.enabled||current.paused||current.pilot_lead_id&&current.pilot_lead_id!==job.lead_id||await blockedEmail(db,lead.email)) {
    await finish(job,"pending","Autopilot paused or recipient suppressed");
    return;
  }
  const login=job.step_key==="welcome"?check(await db.auth.admin.generateLink({
    type:"magiclink",email:lead.email,options:{redirectTo:`${SITE}/prephub?lead=${encodeURIComponent(lead.lead_id)}`}
  })).properties?.action_link:`${SITE}/prephub?lead=${encodeURIComponent(lead.lead_id)}`;
  const pinned=safeInstagram(settings[["applied","ready"].includes(job.stage)?"pinned_application":job.stage==="new"?"pinned_new":"pinned_engaged"]);
  const key=templateKey(job.step_key);
  const override=check(await db.from("prephub_autopilot_copy").select("subject,preheader,body").eq("step_key",key).maybeSingle());
  const section=({credit:"Credit",dti:"Income & Debts",job:"Work History",taxes:"Taxes",documents:"My Documents",savings:"Savings & Fees"} as Record<string,string>)[lead.next_section]||"your next section";
  const {subject,html}=renderNurtureEmail(key,{
    ...details,first:lead.first_name,state:String(lead.assessment?.state||"").toUpperCase(),
    stage:job.stage,score:lead.current_readiness_score||0,section,pinned,login,video,finishReel:safeInstagram(settings.pinned_engaged),
    community:job.stage==="applied"?httpsUrl(settings.community_url):""
  },override||{});
  const finalSettings=await config();
  if(!finalSettings.enabled||finalSettings.paused||finalSettings.pilot_lead_id&&finalSettings.pilot_lead_id!==job.lead_id||await blockedEmail(db,lead.email)) {
    await finish(job,"pending","Autopilot paused or recipient suppressed");
    return;
  }
  const response=await fetch("https://api.resend.com/emails",{
    method:"POST",signal:AbortSignal.timeout(10000),
    headers:{Authorization:"Bearer "+api,"Content-Type":"application/json","Idempotency-Key":"prephub-autopilot-"+job.id},
    body:JSON.stringify({from:details.from,to:[lead.email],reply_to:"info@dpahelpcenter.com",subject,
      html,
      headers:{"List-Unsubscribe":`<${details.unsubscribe}>`,"List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}})
  });
  const receipt=await response.json();
  if(!response.ok||!receipt.id)throw Error("Email acceptance unconfirmed");
  await finish(job,"sent",null,receipt.id);
  check(await db.from("lead_communications").insert({lead_id:lead.id,channel:"email",direction:"outbound",
    provider:"resend",template_key:"prephub_autopilot_"+job.step_key,subject,status:"sent",provider_message_id:receipt.id,metadata:{autopilot_job:job.id}}));
  check(await db.from("prephub_autopilot_leads").update({last_video_sent:job.video_slot}).eq("lead_id",lead.id));
}

async function sweep() {
  const now=Date.now();
  const settings=await config();
  check(await db.from("prephub_autopilot_settings").update({last_heartbeat_at:iso(now)}).eq("id",true));
  if(!settings.enabled||settings.paused)return {ok:true,dispatch:false};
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
  const jobs=check(await db.rpc("prephub_autopilot_claim",{p_channels:["email","task"],p_limit:6}));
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
    return json(await sweep());
  }catch(error){console.error("PrepHub Autopilot request failed",error instanceof Error?error.message:"Unknown");return json({error:"Autopilot unavailable"},503);}
});
