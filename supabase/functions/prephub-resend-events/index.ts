import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.112.3";

const url=Deno.env.get("SUPABASE_URL")!;
const db=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const path=url+"/functions/v1/prephub-resend-events";
const eventStatuses:Record<string,string>={sent:"sent",delivered:"delivered",opened:"opened",clicked:"clicked",bounced:"failed",complained:"failed",failed:"failed"};
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const bytes=new TextEncoder();
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});

function same(a:string,b:string) {
  let diff=a.length^b.length;
  for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);
  return diff===0;
}
async function savedSecret() {
  const {data,error}=await db.rpc("prephub_resend_event_secret");
  if(error)throw error;
  return data;
}
async function signatureValid(req:Request,raw:string,secret:string) {
  const id=req.headers.get("svix-id"),time=req.headers.get("svix-timestamp");
  if(!secret?.startsWith("whsec_")||!id||!time||!/^\d+$/.test(time)||Math.abs(Date.now()/1000-Number(time))>300)return false;
  const decoded=(value:string)=>Uint8Array.from(atob(value),char=>char.charCodeAt(0));
  const key=await crypto.subtle.importKey("raw",decoded(secret.slice(6)),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  for(const sig of (req.headers.get("svix-signature")||"").split(" ")){
    if(!sig.startsWith("v1,"))continue;
    try {
      if(await crypto.subtle.verify("HMAC",key,decoded(sig.slice(3)),bytes.encode(id+"."+time+"."+raw)))return true;
    } catch { /* A later signature may still be valid during rotation. */ }
  }
  return false;
}
async function record(id:string,kind:string,to:unknown){
  const status=eventStatuses[kind];
  if(!uuid.test(id)||!status)return false;
  const prior=await db.from("lead_communications").select("id").eq("provider","resend").eq("channel","email").eq("provider_message_id",id).limit(1).maybeSingle();
  if(prior.error)throw prior.error;
  if(!prior.data)return false;
  if((kind==="bounced"||kind==="complained")&&Array.isArray(to)) {
    const addresses=to.map(value=>String(value).trim().toLowerCase()).filter(email=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
    if(addresses.length){
      const result=await db.from("prephub_email_suppressions").upsert([...new Set(addresses)].map(email=>({email,reason:kind})),
        {onConflict:"email",ignoreDuplicates:true});
      if(result.error)throw result.error;
    }
  }
  const result=await db.rpc("record_prephub_resend_event",{p_provider_id:id,p_status:status,p_kind:kind});
  if(result.error)throw result.error;
  return true;
}
async function provider(route:string,options:RequestInit={}) {
  const key=Deno.env.get("PREPHUB_RESEND_ADMIN_API_KEY")||Deno.env.get("RESEND_API_KEY");
  if(!key)return new Response(null,{status:503});
  return await fetch("https://api.resend.com"+route,{...options,headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},signal:AbortSignal.timeout(7500)});
}
async function configure(){
  if(await savedSecret())return json({ok:true,state:"signing_secret_available"});
  const existing=await provider("/webhooks?limit=100");
  if(!existing.ok)return json({ok:false,operation:"list_webhooks",provider_status:existing.status},424);
  const registered=await existing.json();
  if(registered.data?.some((row:any)=>row.endpoint===path))return json({ok:false,state:"endpoint_exists_signing_secret_missing"},409);
  if(registered.has_more)return json({ok:false,state:"more_webhook_pages_require_review"},409);
  const created=await provider("/webhooks",{method:"POST",body:JSON.stringify({endpoint:path,events:Object.keys(eventStatuses).map(kind=>"email."+kind)})});
  if(!created.ok)return json({ok:false,operation:"create_webhook",provider_status:created.status},424);
  const receipt=await created.json();
  if(typeof receipt.signing_secret!=="string"||!receipt.signing_secret.startsWith("whsec_"))return json({error:"Signing secret was not returned."},502);
  const stored=await db.rpc("prephub_store_resend_event_secret",{p_secret:receipt.signing_secret});
  if(stored.error)throw stored.error;
  return json({ok:true,state:"registered"});
}
async function backfill(){
  const lookup=await db.from("lead_communications").select("provider_message_id,template_key").eq("channel","email").eq("direction","outbound")
    .eq("provider","resend").not("provider_message_id","is",null).gte("occurred_at",new Date(Date.now()-30*86400000).toISOString()).limit(100);
  if(lookup.error)throw lookup.error;
  const ids=[...new Set(lookup.data.map(row=>row.provider_message_id).filter(id=>uuid.test(id)))];
  const tally:Record<string,number>={};
  for(const id of ids){
    const reply=await provider("/emails/"+id);
    if(!reply.ok){
      const k=String(reply.status);
      tally[k]=(tally[k]||0)+1;
      if([401,403,429,503].includes(reply.status))return json({ok:false,operation:"retrieve_email",provider_status:reply.status,available:ids.length,counts:tally},424);
      continue;
    }
    const email=await reply.json();
    const kind=String(email.last_event||"").replace(/^email\./,"");
    if(await record(id,kind,email.to))tally[kind]=(tally[kind]||0)+1;
    else tally.unclassified=(tally.unclassified||0)+1;
    await new Promise(resolve=>setTimeout(resolve,280));
  }
  return json({ok:true,available:ids.length,counts:tally});
}

Deno.serve(async req=>{
  if(req.method!=="POST")return json({error:"Use POST"},405);
  try {
    const worker=req.headers.get("x-worker-secret");
    if(worker){
      const {data:secret}=await db.rpc("prephub_autopilot_secret");
      if(!secret||!same(worker,secret))return json({error:"Unauthorized"},401);
      const {action}=await req.json();
      if(action==="configure")return await configure();
      if(action==="backfill")return await backfill();
      return json({error:"Unknown operation"},400);
    }
    const raw=await req.text();
    if(raw.length>64000)return json({error:"Payload too large"},413);
    if(!await signatureValid(req,raw,await savedSecret()))return json({error:"Invalid signature"},401);
    const event=JSON.parse(raw);
    await record(event.data?.email_id||"",String(event.type||"").replace(/^email\./,""),event.data?.to);
    return json({ok:true});
  }catch{
    return json({error:"Resend event processing failed"},503);
  }
});
