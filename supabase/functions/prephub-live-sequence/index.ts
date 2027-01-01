import {SPECIALIST_TEXT} from "../../../manager/specialist-signature.mjs";
import { spaceText } from "../../../manager/text-spacing.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { RoomServiceClient } from "npm:livekit-server-sdk@2.20.1";
import { signedOptOut } from "../_shared/webinar-email.ts";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";
import { dpaEmailParagraphs, renderDpaEmail } from "../../../manager/dpa-email-brand.mjs";
import { bookingLink } from "../_shared/booking-link.ts";
import { BOOK, EVENT, PREP, PREP_LINE, PROGRAMS, TOPICS, fill } from "../../../manager/event-track.mjs";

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
// A short link for texts: the delivery id and part of its signature.
const pack = (id: string) => btoa(String.fromCharCode(...id.replace(/-/g,"").match(/../g)!.map(h=>parseInt(h,16)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
async function shortKey(id: string) { return pack(id)+"."+(await signature(id)).slice(0,16); }
async function readShort(k: string) {
  const [code,sig]=k.split(".");
  if(!/^[\w-]{22}$/.test(code||"")||!/^[0-9a-f]{16}$/.test(sig||""))return null;
  const h=[...atob(code.replace(/-/g,"+").replace(/_/g,"/"))].map(c=>c.charCodeAt(0).toString(16).padStart(2,"0")).join("");
  const id=[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join("-"), full=await signature(id);
  return same(sig,full.slice(0,16))?{id,token:id+"."+full}:null;
}
const longDate = (day: string) => new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",timeZone:"UTC"}).format(new Date(day+"T12:00Z"));
async function sendText(job: any, body: string) {
  const cfg=await rpc("prephub_sms_config"), sid=String(cfg?.account||get("TWILIO_ACCOUNT_SID")).trim(), tk=get("TWILIO_AUTH_TOKEN").trim();
  const svc=String(get("TWILIO_MESSAGING_SERVICE_SID")||cfg?.service||"").trim();
  if(!sid||!tk||!job.test&&!await rpc("event_text_ok",{p_delivery:job.id}))return null;
  return await fetch("https://api.twilio.com/2010-04-01/Accounts/"+sid+"/Messages.json",{method:"POST",signal:AbortSignal.timeout(8000),
    headers:{Authorization:"Basic "+btoa(sid+":"+tk),"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({To:job.phone,From:"+16892681400",...(svc?{MessagingServiceSid:svc}:{}),Body:spaceText(body)})});
}
async function deliver(job: any) {
  const step=EVENT.find(s=>s.id===job.piece); if(!step)return ["held",null];
  const token=job.id+"."+await signature(job.id), key=await shortKey(job.id), link=(action: string)=>route+"?action="+action+"&token="+token;
  const links: Record<string,string>={register:link("register"),join:link("join"),prephub:site+"/prephub/",friend:site+"/invite/"};
  // Only someone at 100% is offered a call. Everyone else gets their way into PREPHUB.
  const mine=step.call&&job.lead?(await db.from("prephub_leads").select("current_readiness_score").eq("id",job.lead).maybeSingle()).data:null;
  const book=Boolean(step.call&&job.call&&Number(mine?.current_readiness_score)>=100), prep=Boolean(step.call&&job.lead&&!book); if(book)links.book=await bookingLink(job.lead);
  const first=String(job.first||"").trim().split(/\s+/)[0]||"there", words={subject:job.edit?.subject||step.subject,body:job.edit?.body||step.body};
  const values={first,date:longDate(job.event),next:longDate(job.event),topic:TOPICS[job.event as keyof typeof TOPICS]||"your next step toward a home",programs:PROGRAMS.FL,join:site+"/live/?k="+key+(step.id==="spotSms"?"&s=1":"")};
  let response: Response|null;
  if(job.channel==="email"){
    if(!get("RESEND_API_KEY"))return ["held",null];
    const email=String(job.email||"").trim().toLowerCase(), publisher=await dpaEmailPublisher(db,email), subject=fill(words.subject,values), body=fill(words.body,values)+(book?"\n\n"+step.call:prep?"\n\n"+PREP_LINE:"");
    const day=new Intl.DateTimeFormat("en-US",{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"}).format(new Date(job.event+"T12:00Z")).toUpperCase();
    const actions=[...(book?[BOOK]:prep?[PREP]:[]),...(step.buttons||[])].map(([label,to]: string[])=>({label,url:links[to]}));
    const html=renderDpaEmail({...publisher,title:subject,preheader:step.about,eyebrow:"PREPHUB LIVE · "+day+" · 7 PM ET",bodyHtml:dpaEmailParagraphs(body),actions,closing:true,business:"DPA Help Center"})
      +'<img src="'+esc(link("open"))+'" width="1" height="1" alt="" style="display:block">';
    response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8000),
      headers:{Authorization:"Bearer "+get("RESEND_API_KEY"),"Content-Type":"application/json","Idempotency-Key":"prephub-live/"+job.id},
      body:JSON.stringify({from:"DPA Help Center <ready@mail.dpahelpcenter.com>",reply_to:"info@dpahelpcenter.com",to:[email],subject,html,
        text:body+"\n\n"+actions.map((a: any)=>a.label+": "+a.url).join("\n")+"\n\n"+SPECIALIST_TEXT+"\n"+publisher.address+"\nUnsubscribe: "+publisher.unsubscribeUrl,
        headers:dpaUnsubscribeHeaders(publisher.unsubscribeUrl)})});
  }else response=await sendText(job,fill(words.body,values));
  if(!response)return ["held",null];
  if(!response.ok)return [response.status>=500?"uncertain":"failed",null];
  const result=await response.json(), id=result.id||result.sid;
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
      const jobs=await rpc("prephub_live_due",{p_sms:true});
      await Promise.all((jobs??[]).map(async (job:any)=>{
        let result:any[]=["uncertain",null];
        try {result=await deliver(job);}catch {/* Uncertain deliveries are held to avoid duplicates. */}
        await rpc("prephub_live_delivery_result",{p_id:job.id,p_status:result[0],p_provider:result[1]});
      }));
      return json({processed:jobs?.length??0});
    }
    // Our own look at any message, sent only to Doug. The buttons are samples because no one is signed up from it.
    if(action==="preview"&&request.method==="POST"){
      const candidate=request.headers.get("x-prephub-live-worker")||"";
      if(!candidate||!await rpc("prephub_live_worker_authorized",{p_secret:candidate}))return json({error:"Forbidden"},403);
      const b=await request.json(), out:unknown[]=[];
      for(const piece of (b.pieces||[]).slice(0,20)){
        const step=EVENT.find(s=>s.id===piece); if(!step||step.ch==="call")continue;
        out.push([piece,...await deliver({id:crypto.randomUUID(),event:b.event,piece,channel:step.ch==="text"?"sms":"email",email:"drtglobal+event@gmail.com",phone:"+16892828783",first:"Doug",state:b.state,test:true,lead:b.lead,call:Boolean(b.lead)})]);
      }
      return json({out});
    }
    if(action==="go"&&request.method==="GET"){
      const found=await readShort(url.searchParams.get("k")||"");
      if(!found){headers.set("Location",site+"/webinar/prephub-live/");return new Response(null,{status:302,headers});}
      const room=await rpc("prephub_live_tracking",{p_id:found.id,p_action:"join"});
      if(room&&url.searchParams.get("s")==="1"){headers.set("Location",eventPage(room.event,found.token,true));return new Response(null,{status:302,headers});}
      headers.set("Location",room?route+"?action=event-join&event="+room.event+"&token="+found.token:site+"/webinar/prephub-live/");
      return new Response(null,{status:302,headers});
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
        if(Date.now()<start-10*60000){headers.set("Location",eventPage(event,signed));return new Response(null,{status:302,headers});}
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
