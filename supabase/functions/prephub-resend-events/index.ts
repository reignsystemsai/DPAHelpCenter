import {isReferralAcknowledgement} from "../_shared/prephub-credit-repair-referral.mjs";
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
  return await fetch("https://api.resend.com"+route,{...options,headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",...options.headers},signal:AbortSignal.timeout(7500)});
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
const qaRecipient="info@dpahelpcenter.com";
const qaSubject="PREPHUB email tracking test";
const qaTemplate="qa_resend_tracking";
async function tracking(sendTest:boolean){
  const from=Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>";
  const domain=from.match(/@([a-z0-9.-]+)>?$/i)?.[1].toLowerCase();
  const domains=await provider("/domains?limit=100");
  if(!domains.ok)return json({ok:false,operation:"list_domains",provider_status:domains.status},424);
  const row=(await domains.json()).data?.find((item:any)=>item.name===domain&&item.status==="verified");
  if(!row||!uuid.test(row.id))return json({ok:false,operation:"find_verified_sender",domain},409);
  const changed=await provider("/domains/"+row.id,{method:"PATCH",body:JSON.stringify({open_tracking:true,click_tracking:true})});
  if(!changed.ok)return json({ok:false,operation:"update_tracking",provider_status:changed.status},424);
  let confirmed=await provider("/domains/"+row.id);
  if(confirmed.ok){
    const first=await confirmed.clone().json();
    if(first.open_tracking===false||first.click_tracking===false){
      // Retry one feature at a time when the provider accepts a combined update without applying it.
      for(const [field,camel] of [["open_tracking","openTracking"],["click_tracking","clickTracking"]]){
        if(first[field]!==false)continue;
        const retry=await provider("/domains/"+row.id,{method:"PATCH",body:JSON.stringify({[field]:true})});
        if(!retry.ok)return json({ok:false,operation:"update_"+field,provider_status:retry.status},424);
        const current=await provider("/domains/"+row.id);
        if(current.ok&&(await current.json())[field]===false)
          await provider("/domains/"+row.id,{method:"PATCH",body:JSON.stringify({[camel]:true})});
      }
      confirmed=await provider("/domains/"+row.id);
    }
  }
  if(!confirmed.ok)return json({ok:false,operation:"verify_tracking",provider_status:confirmed.status},424);
  const settings=await confirmed.json();
  const flags={open_tracking:settings.open_tracking??settings.openTracking??null,click_tracking:settings.click_tracking??settings.clickTracking??null};
  const trackingConfirmed=flags.open_tracking===true&&flags.click_tracking===true;
  if(!trackingConfirmed)return json({ok:false,operation:"verify_tracking",domain,...flags},424);
  const webhooks=await provider("/webhooks?limit=100");
  if(!webhooks.ok)return json({ok:false,operation:"list_webhooks",provider_status:webhooks.status},424);
  const hook=(await webhooks.json()).data?.find((item:any)=>item.endpoint===path&&item.status==="enabled");
  if(!hook||!await savedSecret())return json({ok:false,operation:"verify_webhook"},424);
  const wanted=Object.keys(eventStatuses).map(kind=>"email."+kind);
  if(!wanted.every(event=>hook.events?.includes(event))){
    const updated=await provider("/webhooks/"+hook.id,{method:"PATCH",body:JSON.stringify({events:[...new Set([...(hook.events||[]),...wanted])]})});
    if(!updated.ok)return json({ok:false,operation:"subscribe_webhook",provider_status:updated.status},424);
  }
  const proof={ok:true,domain,...flags,tracking_confirmed:trackingConfirmed,settings_write_status:changed.status,webhook_id:hook.id,webhook_events:wanted};
  if(!sendTest)return json(proof);
  const already=await db.from("lead_communications").select("provider_message_id").eq("template_key",qaTemplate).eq("subject",qaSubject).limit(1).maybeSingle();
  if(already.error)throw already.error;
  if(already.data)return json({...proof,email_id:already.data.provider_message_id,already_sent:true});
  const suppressed=await db.from("prephub_email_suppressions").select("email").eq("email",qaRecipient).maybeSingle();
  if(suppressed.error)throw suppressed.error;
  if(suppressed.data)return json({ok:false,operation:"test_email_recipient_suppressed"},409);
  const sent=await provider("/emails",{method:"POST",headers:{"Idempotency-Key":"prephub-open-click-test-doug-20261203"},body:JSON.stringify({
    from,to:[qaRecipient],subject:qaSubject,html:'<p>Doug, this is the PREPHUB email tracking test. Please open this email with images enabled and click the link below.</p><p><a href="https://www.dpahelpcenter.com/prephub/">Open PREPHUB</a></p>',
  })});
  if(!sent.ok)return json({ok:false,operation:"send_test_email",provider_status:sent.status},424);
  const receipt=await sent.json();
  if(!uuid.test(receipt.id))return json({ok:false,operation:"verify_test_email_receipt"},424);
  // Use a matching owner record only. Do not attach QA mail to a customer lead.
  const owner=await db.from("prephub_leads").select("id").eq("email",qaRecipient)
    .in("first_name",["Doug","Douglas","Test"]).order("updated_at",{ascending:false}).limit(1).maybeSingle();
  if(owner.error)throw owner.error;
  if(owner.data){
    const log=await db.from("lead_communications").insert({
      lead_id:owner.data.id,channel:"email",direction:"outbound",provider:"resend",template_key:qaTemplate,
      subject:qaSubject,summary:"Doug requested this tracking test.",status:"sent",provider_message_id:receipt.id,metadata:{test:true}
    });
    if(log.error&&log.error.code!=="23505")throw log.error;
  }
  return json({...proof,email_id:receipt.id,manager_test_row:!!owner.data});
}
async function trackingTestStatus(id:unknown){
  if(typeof id!=="string"||!uuid.test(id))return json({error:"Invalid email ID"},400);
  const res=await provider("/emails/"+id);
  if(!res.ok)return json({ok:false,provider_status:res.status},424);
  const message=await res.json();
  if(message.subject!==qaSubject||!(message.to||[]).includes(qaRecipient))return json({error:"Not the tracking test"},404);
  const log=await db.from("lead_communications").select("status,metadata").eq("provider_message_id",id).eq("template_key",qaTemplate).maybeSingle();
  if(log.error)throw log.error;
  return json({ok:true,provider_event:message.last_event,manager_status:log.data?.status||null,manager_open_seen:log.data?.metadata?.resend_open_seen===true});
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

async function acknowledgePartnerEmail(event: {data?: {email_id?: string; to?: unknown}}) {
  const domain = Deno.env.get("PREPHUB_PARTNER_REPLY_DOMAIN")?.trim().toLowerCase();
  const key = Deno.env.get("RESEND_API_KEY");
  const id = event.data?.email_id ?? "";
  const recipients = Array.isArray(event.data?.to) ? event.data.to : [];
  if (!domain || !key || !uuid.test(id)) return false;
  const matching = recipients.filter((recipient: unknown): recipient is string =>
    typeof recipient === "string" && recipient.toLowerCase().endsWith("@" + domain));
  if (matching.length !== 1) return false;
  const local = matching[0].split("@")[0];
  const reference = local.startsWith("prephub-") ? local.slice(8) : "";
  if (!uuid.test(reference)) return false;
  const received = await fetch("https://api.resend.com/emails/receiving/" + id, {
    headers: {authorization: "Bearer " + key}, signal: AbortSignal.timeout(7000),
  });
  if (!received.ok) throw new Error("Inbound email could not be retrieved");
  const message = await received.json();
  if (!Array.isArray(message.to) || !message.to.some((address: unknown) =>
    typeof address === "string" && address.toLowerCase() === matching[0].toLowerCase())) return false;
  const headers = message.headers as Record<string,string> | undefined;
  const automated = Object.entries(headers ?? {}).some(([name,value]) =>
    name.toLowerCase()==="auto-submitted" && String(value).trim().toLowerCase()!=="no");
  if (automated || typeof message.from!=="string" || typeof message.text!=="string") return false;
  const sender = message.from.match(/<([^<>]+)>$/)?.[1] ?? message.from;
  const firstLine = message.text.trim().split(/\r?\n/)[0] ?? "";
  if (!isReferralAcknowledgement(firstLine)) return false;
  const {data,error} = await db.rpc("prephub_ack_partner_referral",{p_channel:"email",
    p_sender:sender.trim(),p_event_id:id,p_reference:reference});
  if (error) throw error;
  return data===true;
}

Deno.serve(async req=>{
  if(req.method!=="POST")return json({error:"Use POST"},405);
  try {
    const worker=req.headers.get("x-worker-secret");
    if(worker){
      const {data:secret}=await db.rpc("prephub_autopilot_secret");
      if(!secret||!same(worker,secret))return json({error:"Unauthorized"},401);
      const {action,email_id}=await req.json();
      if(action==="configure")return await configure();
      if(action==="backfill")return await backfill();
      if(action==="tracking_settings")return await tracking(false);
      if(action==="tracking_test")return await tracking(true);
      if(action==="tracking_test_status")return await trackingTestStatus(email_id);
      return json({error:"Unknown operation"},400);
    }
    const raw=await req.text();
    if(raw.length>64000)return json({error:"Payload too large"},413);
    if(!await signatureValid(req,raw,await savedSecret()))return json({error:"Invalid signature"},401);
    const event=JSON.parse(raw);
    if(event.type==="email.received")return json({ok:true,acknowledged:await acknowledgePartnerEmail(event)});
    await record(event.data?.email_id||"",String(event.type||"").replace(/^email\./,""),event.data?.to);
    return json({ok:true});
  }catch{
    return json({error:"Resend event processing failed"},503);
  }
});
