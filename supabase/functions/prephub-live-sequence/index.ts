import { smsSender, shortDomain, shortSmsFits } from "../_shared/prephub-short-sms.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { RoomServiceClient } from "npm:livekit-server-sdk@2.20.1";
import { signedOptOut } from "../_shared/webinar-email.ts";
import { renderBrandedEmail } from "../../../manager/prephub-live-email.mjs";
import { render } from "../../../manager/prephub-live-sequence.mjs";

const get = (name: string) => Deno.env.get(name) || "";
const project = get("SUPABASE_URL");
const secret = get("SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(project,secret,{auth:{persistSession:false}});
const site = "https://www.dpahelpcenter.com";
function replayPlaceholder(event: string) {
  const url = new URL("/webinar/prephub-live/replay/", site);
  url.searchParams.set("event", event);
  return url.href;
}
function eventPage(event: string, token: string, seat=false, test=false) {
  const day = new Date(event+"T12:00:00Z");
  const month = new Intl.DateTimeFormat("en-US",{month:"short",timeZone:"UTC"}).format(day).toLowerCase();
  const target = new URL("/prephub-live/"+month+"-"+day.getUTCDate()+"/",site);
  target.hash=new URLSearchParams({...(token?{invite:token}:{}),...(seat?{seat:"1"}:{}),...(test?{test:"1"}:{})}).toString();
  return target.href;
}
const route = project + "/functions/v1/prephub-live-sequence";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const origins = [site,"https://dpahelpcenter.com"];
const enc = new TextEncoder();
const signKey = crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
const hex = (source: ArrayBuffer) => [...new Uint8Array(source)].map(b=>b.toString(16).padStart(2,"0")).join("");
async function signature(value: string) {
  return hex(await crypto.subtle.sign("HMAC",await signKey,enc.encode("prephub-live-sequence:"+value)));
}
function same(a: string,b: string) {
  if(a.length!==b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
async function rpc(name: string,args: Record<string,unknown>={}) {
  const result=await db.rpc(name,args);
  if(result.error)throw result.error;
  return result.data;
}
const esc = (s: string) => s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);
async function smsRoute() {
  const token = get("TWILIO_AUTH_TOKEN").trim();
  if (get("PREPHUB_SMS_SHORT_DOMAIN") !== shortDomain || !token) return null;
  const config = await rpc("prephub_sms_config");
  const service = get("TWILIO_MESSAGING_SERVICE_SID").trim() || config.service;
  const account = config.account?.trim() || get("TWILIO_ACCOUNT_SID").trim();
  if (!/^MG[0-9a-f]{32}$/i.test(service) || !/^AC[0-9a-f]{32}$/i.test(account)) return null;
  return {service, account, token};
}
async function deliver(job: any, sms: Awaited<ReturnType<typeof smsRoute>>) {
  const token=job.id+"."+await signature(job.id);
  const link=(action: string)=>route+"?action="+action+"&token="+token;
  const email=String(job.email||"").trim().toLowerCase();
  const unsubscribe=new URL(project+"/functions/v1/webinar-public");
  unsubscribe.search=new URLSearchParams({action:"unsubscribe",email,sig:await signedOptOut(email,secret)}).toString();
  const date=new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",timeZone:"UTC"}).format(new Date(job.event+"T12:00Z"));
  const links={date,register:link("register"),join:link("join"),replay:link("replay"),prephub:link("join"),unsubscribe:unsubscribe.href,pixel:link("open")};
  let response: Response;
  if(job.channel==="email"){
    if(!get("RESEND_API_KEY"))return ["held",null];
    const firstName = typeof job.firstName === "string" ? job.firstName
      : await rpc("prephub_live_email_first_name",{p_delivery:job.id});
    const message=renderBrandedEmail(job.piece,job.edit,links,firstName);
    response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8000),
      headers:{Authorization:"Bearer "+get("RESEND_API_KEY"),"Content-Type":"application/json","Idempotency-Key":"prephub-live/"+job.id},
      body:JSON.stringify({from:"DPA Help Center <ready@mail.dpahelpcenter.com>",to:[email],subject:message.subject,
        text:message.text,html:message.html,
        headers:{"List-Unsubscribe":"<"+unsubscribe.href+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}})});
  }else{
    if(!sms||!await rpc("prephub_live_sms_send_allowed",{p_delivery:job.id,p_phone:job.phone}))return ["held",null];
    const first=typeof job.firstName==="string"?job.firstName:await rpc("prephub_live_email_first_name",{p_delivery:job.id});
    const message=render(job.piece,job.edit,{...links,first:first?.trim()||"there"});
    if (!shortSmsFits(message.text)) return ["held",null];
    const {account,service,token} = sms;
    response=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+account+"/Messages.json",{method:"POST",signal:AbortSignal.timeout(8000),
      headers:{Authorization:"Basic "+btoa(account+":"+token)},
      body:new URLSearchParams({From:smsSender,To:job.phone,MessagingServiceSid:service,ShortenUrls:"true",Body:message.text})});
  }
  if(!response.ok)return [response.status>=500?"uncertain":"failed",null];
  const result=await response.json();
  if (job.channel === "sms" && (result.from !== smsSender || result.to !== job.phone ||
      result.messaging_service_sid !== sms?.service)) return ["uncertain",null];
  const id=result.id||result.sid;
  return typeof id==="string"?["accepted",id]:["uncertain",null];
}
function joinUrl(room: any, token: string) {
  const url=new URL("/webinar/live/",site);
  url.searchParams.set("id",room.room);
  url.hash=new URLSearchParams({invite:room.invite,monthly:token}).toString();
  return url.href;
}
async function verifyJoin(room: any, body: any) {
  const host=get("LIVEKIT_URL");
  if(!/^wss:\/\//.test(host)||!uuid.test(body.guest||"")||!uuid.test(body.session||"")||!uuid.test(body.join||"")||body.session!==room.session)return false;
  const viewer="viewer-"+hex(await crypto.subtle.digest("SHA-256",enc.encode(room.room+":"+body.guest))).slice(0,40);
  const client=new RoomServiceClient(host.replace(/^wss:/,"https:"),get("LIVEKIT_API_KEY"),get("LIVEKIT_API_SECRET"));
  const participant=await client.getParticipant("dpa-"+body.session,viewer);
  return participant.identity===viewer;
}
Deno.serve(async request=>{
  const url=new URL(request.url);
  const action=url.searchParams.get("action")||"";
  const origin=request.headers.get("origin")||"";
  const headers=new Headers({"Cache-Control":"no-store","Referrer-Policy":"no-referrer",Vary:"Origin","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type"});
  if(origins.includes(origin))headers.set("Access-Control-Allow-Origin",origin);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
  const json=(body:unknown,status=200)=>Response.json(body,{status,headers});
  try{
    if(action==="dispatch"&&request.method==="POST"){
      const candidate=request.headers.get("x-prephub-live-worker")||"";
      if(!candidate||!await rpc("prephub_live_worker_authorized",{p_secret:candidate}))return json({error:"Forbidden"},403);
      const sms=await smsRoute().catch(()=>null);
      const jobs=await rpc("prephub_live_due",{p_sms:!!sms});
      await Promise.all((jobs??[]).map(async (job:any)=>{
        let result:any[]=["uncertain",null];
        try {result=await deliver(job,sms);}catch {/* Uncertain deliveries are held to avoid duplicates. */}
        await rpc("prephub_live_delivery_result",{p_id:job.id,p_status:result[0],p_provider:result[1]});
      }));
      return json({processed:jobs?.length??0});
    }
    if(action.startsWith("event-")){
      const event=url.searchParams.get("event")||"";
      if(!/^\d{4}-\d{2}-\d{2}$/.test(event))return json({error:"Event unavailable"},404);
      const cfg=await rpc("prephub_live_event_details",{p_date:event});
      if(!cfg)return json({error:"Event unavailable"},404);
      const start=Date.parse(cfg.start);
      if(action==="event-info"&&request.method==="GET")return json({event,start,video:cfg.video});
      if(action==="event-replay"&&request.method==="GET"){
        headers.set("Location",cfg.replay||replayPlaceholder(event));
        return new Response(null,{status:302,headers});
      }
      const signed=url.searchParams.get("token")||"";
      const [deliveryId,mac]=signed.split(".");
      const valid=uuid.test(deliveryId||"")&&signed.length===101;
      const personal=valid&&same(mac,await signature(deliveryId));
      const guest=valid&&same(mac,await signature("guest:"+event+":"+deliveryId));
      const detail=personal?await rpc("prephub_live_tracking",{p_id:deliveryId,p_action:"details"}):null;
      if(personal&&detail?.event!==event)return json({error:"The link belongs to a different PREPHUB Live event."},409);
      if(action==="event-join"&&request.method==="GET"){
        if(Date.now()<start-5*60000){headers.set("Location",eventPage(event,signed));return new Response(null,{status:302,headers});}
        if(Date.now()>=start+3*3600000){headers.set("Location",cfg.replay||replayPlaceholder(event));return new Response(null,{status:302,headers});}
        const target=new URL(joinUrl(cfg,personal?signed:""));
        if(guest)target.hash=new URLSearchParams({invite:cfg.invite,monthly:signed,event}).toString();
        headers.set("Location",target.href);
        return new Response(null,{status:302,headers});
      }
      if(action==="event-register"&&request.method==="POST"&&origins.includes(origin)){
        if(Date.now()>=start+2*3600000)return json({error:"This registration has closed."},410);
        if(personal){
          const result=await rpc("prephub_live_tracking",{p_id:deliveryId,p_action:"register"});
          return json(result?{ok:true}:{error:"This registration could not be saved."},result?200:409);
        }
        if(guest)return json({ok:true,guestToken:signed});
        if(signed)return json({error:"This invitation is unavailable."},404);
        const body=await request.json();
        const first=typeof body.firstName==="string"?body.firstName.trim():"";
        const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
        if(!first||first.length>80||email.length>254||!/^\S+@\S+\.\S+$/.test(email))return json({error:"Enter your first name and a valid email address."},400);
        const ip=(request.headers.get("cf-connecting-ip")||request.headers.get("x-real-ip")||"unknown").trim();
        const visitor=hex(await crypto.subtle.digest("SHA-256",enc.encode(secret+"|"+ip)));
        const result=await rpc("reserve_public_prephub_live",{p_webinar:cfg.room,p_event:cfg.start,p_email:email,p_first:first,p_question:"",p_instagram:false,p_visitor:visitor});
        if(!result?.id)return json({error:result?.error==="registration_limit"?"Too many registration attempts. Please try later.":"This registration could not be saved."},result?.error==="registration_limit"?429:409);
        return json({ok:true,guestToken:result.id+"."+await signature("guest:"+event+":"+result.id)});
      }
      return json({error:"Event unavailable"},404);
    }

    const token=url.searchParams.get("token")||"";
    const joinedDate=url.searchParams.get("event")||"";
    if(action==="joined"&&request.method==="POST"&&origins.includes(origin)&&/^\d{4}-\d{2}-\d{2}$/.test(joinedDate)){
      const [registration,mac]=token.split(".");
      if(!uuid.test(registration||"")||token.length!==101||!same(mac,await signature("guest:"+joinedDate+":"+registration)))return json({ok:false},403);
      const room=await rpc("prephub_live_event_details",{p_date:joinedDate});
      const body=await request.json();
      if(!room||!await verifyJoin(room,body))return json({ok:false},403);
      return json({ok:await rpc("prephub_live_guest_attended",{p_registration:registration,p_date:joinedDate,p_session:body.session,p_join:body.join})});
    }
    const [id,sig]=token.split(".");
    if(!uuid.test(id||"")||!sig||token.length!==101||!same(sig,await signature(id)))return json({error:"Link unavailable"},404);
    const track=(p_action: string,p_session: string|null=null,p_join: string|null=null)=>
      rpc("prephub_live_tracking",{p_id:id,p_action,p_session,p_join});
    if(action==="open"&&request.method==="GET"){
      await track("open");
      headers.set("Content-Type","image/gif");
      return new Response(Uint8Array.from(atob("R0lGODlhAQABAIABAP///wAAACwAAAAAAQABAAACAkQBADs="),c=>c.charCodeAt(0)),{headers});
    }
    if(action==="joined"&&request.method==="POST"&&origins.includes(origin)){
      const body=await request.json();
      const room=await track("details");
      if(!room||!await verifyJoin(room,body))return json({ok:false},403);
      return json({ok:!!await track("joined",body.session,body.join)});
    }
    if(["register","join","replay"].includes(action)&&request.method==="GET"){
      const room=await track(action==="replay"?"replay":"join");
      if(!room)return json({error:"This link is unavailable"},404);
      headers.set("Location",eventPage(room.event,token,action==="register"));
      return new Response(null,{status:302,headers});
    }
    return json({error:"Link unavailable"},404);
  }catch{return json({error:"PREPHUB Live is temporarily unavailable"},503);}
});
