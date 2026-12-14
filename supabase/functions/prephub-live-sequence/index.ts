import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { RoomServiceClient } from "npm:livekit-server-sdk@2.20.1";
import { signedOptOut } from "../_shared/webinar-email.ts";
import { render } from "../../../manager/prephub-live-sequence.mjs";

const get = (name: string) => Deno.env.get(name) || "";
const project = get("SUPABASE_URL");
const secret = get("SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(project,secret,{auth:{persistSession:false}});
const site = "https://www.dpahelpcenter.com";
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
function bodyHtml(text: string, pixel: string) {
  const body=text.split("\n").map(line=>{
    const match=line.match(/^(.*?): (https:\/\/[^\s]+)$/);
    return match ? '<p><a href="'+esc(match[2])+'">'+esc(match[1])+'</a></p>'
      : line ? '<p>'+esc(line)+'</p>' : '';
  }).join("");
  return '<main style="font:16px Arial,sans-serif;color:#081f5c"><strong>PREPHUB LIVE</strong>'+body+
    '<img src="'+esc(pixel)+'" width="1" height="1" alt=""></main>';
}
const smsFrom = () => get("PREPHUB_LIVE_TWILIO_APPROVED")==="true" && get("PREPHUB_TWILIO_STOP_CONFIGURED")==="true" &&
  /^\+1(?:800|833|844|855|866|877|888)\d{7}$/.test(get("PREPHUB_LIVE_TWILIO_FROM")) &&
  get("TWILIO_ACCOUNT_SID") && get("TWILIO_AUTH_TOKEN") ? get("PREPHUB_LIVE_TWILIO_FROM") : "";
async function deliver(job: any, from: string) {
  const token=job.id+"."+await signature(job.id);
  const link=(action: string)=>route+"?action="+action+"&token="+token;
  const email=String(job.email||"").trim().toLowerCase();
  const unsubscribe=new URL(project+"/functions/v1/webinar-public");
  unsubscribe.search=new URLSearchParams({action:"unsubscribe",email,sig:await signedOptOut(email,secret)}).toString();
  const date=new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",timeZone:"UTC"}).format(new Date(job.event+"T12:00Z"));
  const message=render(job.piece,job.edit,{date,register:link("register"),join:link("join"),replay:link("replay"),prephub:site+"/prephub/",unsubscribe:unsubscribe.href});
  let response: Response;
  if(job.channel==="email"){
    if(!get("RESEND_API_KEY"))return ["held",null];
    response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8000),
      headers:{Authorization:"Bearer "+get("RESEND_API_KEY"),"Content-Type":"application/json","Idempotency-Key":"prephub-live/"+job.id},
      body:JSON.stringify({from:"DPA Help Center <ready@mail.dpahelpcenter.com>",to:[email],subject:message.subject,
        text:message.text,html:bodyHtml(message.text,link("open")),
        headers:{"List-Unsubscribe":"<"+unsubscribe.href+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}})});
  }else{
    if(!from)return ["held",null];
    const account=get("TWILIO_ACCOUNT_SID");
    response=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+account+"/Messages.json",{method:"POST",signal:AbortSignal.timeout(8000),
      headers:{Authorization:"Basic "+btoa(account+":"+get("TWILIO_AUTH_TOKEN"))},
      body:new URLSearchParams({From:from,To:job.phone,Body:message.text})});
  }
  if(!response.ok)return [response.status>=500?"uncertain":"failed",null];
  const result=await response.json();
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
      const from=smsFrom();
      const jobs=await rpc("prephub_live_due",{p_sms:!!from});
      await Promise.all((jobs??[]).map(async (job:any)=>{
        let result:any[]=["uncertain",null];
        try {result=await deliver(job,from);}catch {/* Uncertain deliveries are held to avoid duplicates. */}
        await rpc("prephub_live_delivery_result",{p_id:job.id,p_status:result[0],p_provider:result[1]});
      }));
      return json({processed:jobs?.length??0});
    }
    const token=url.searchParams.get("token")||"";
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
    if(action==="register"&&request.method==="GET"&&request.headers.get("sec-fetch-user")!=="?1"){
      headers.set("Content-Type","text/html;charset=utf-8");
      return new Response('<!doctype html><title>PREPHUB Live</title><h1>PREPHUB Live</h1><form method="post"><button>Save my seat</button></form>',{headers});
    }
    if(action==="register"&&["GET","POST"].includes(request.method)){
      const room=await track("register");
      if(!room)return json({error:"This event registration is closed"},410);
      headers.set("Content-Type","text/html;charset=utf-8");
      return new Response('<!doctype html><title>Seat saved | PREPHUB Live</title><h1>Your seat is saved</h1><p>PREPHUB Live · '+esc(room.event)+' · 7 PM ET</p><a href="'+esc(joinUrl(room,token))+'">Open the PREPHUB Live Room</a>',{headers});
    }
    if(["join","replay"].includes(action)&&request.method==="GET"){
      const room=await track(action);
      const destination=room&&(action==="join"?joinUrl(room,token):room.replay);
      if(!destination)return json({error:"This link is unavailable"},404);
      headers.set("Location",destination);
      return new Response(null,{status:302,headers});
    }
    return json({error:"Link unavailable"},404);
  }catch{return json({error:"PREPHUB Live is temporarily unavailable"},503);}
});
