import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { normalizeManyChat } from "./payload.mjs";
import { nextPrepHubWebinar } from "../../../manager/prephub-webinar-schedule.mjs";
import { nurtureLeadContext, renderNurtureEmail } from "../../../manager/nurture-templates.mjs";
import { renderLivePiece } from "../../../webinar/prephub-live/templates.mjs";
import { MONTHLY_PHOTO, monthlyInvite } from "../_shared/prephub-monthly-live.ts";
import { signedOptOut } from "../_shared/webinar-email.ts";

const project = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(project, serviceKey, {auth:{persistSession:false}});
const site = "https://www.dpahelpcenter.com";
const bytes = new TextEncoder();

function json(body: unknown, status=200) {
  return new Response(JSON.stringify(body), {status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
}
function checked<T>(response: {data:T,error:unknown}) {
  if (response.error) throw Error("ManyChat database request failed");
  return response.data;
}
async function digest(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes.encode(value))),
    value=>value.toString(16).padStart(2,"0")).join("");
}
async function fail(request: string,status: number,result: string,error: string) {
  try { checked(await db.rpc("manychat_log",{p_request:request,p_status:status,p_result:result})); }
  catch { console.error("ManyChat audit write failed",request,status); }
  return json({ok:false,error,request_id:request},status);
}

type Mail = {id:string,lead_id:string,step:string,event_at:string|null,recipient:string,attempt:number};
async function sendMail(job: Mail) {
  let subject = job.event_at ? "You’re invited to PREPHUB Live" : "Welcome to the DPA Help Center";
  const finish = async (outcome:string, receipt:string|null=null) =>
    checked(await db.rpc("manychat_finish_mail",{p_id:job.id,p_attempt:job.attempt,p_outcome:outcome,p_subject:subject,p_receipt:receipt}));
  try {
    const lead = checked(await db.from("prephub_autopilot_snapshot").select("*").eq("id",job.lead_id).maybeSingle());
    if (!lead||lead.archived_at||lead.deleted_at||lead.purging_at||lead.email_paused||lead.assessment?.manychat?.is_test) {
      await finish("canceled"); return;
    }
    if (job.event_at&&(Date.parse(job.event_at)<=Date.now()||lead.nurture_track!=="prephub")) {
      await finish("canceled"); return;
    }
    const email = String(lead.email).trim().toLowerCase();
    if (email!==job.recipient.trim().toLowerCase()) { await finish("canceled"); return; }
    const suppressed = checked(await db.from("prephub_email_suppressions").select("email").eq("email",email).maybeSingle());
    if (suppressed) { await finish("canceled"); return; }
    const publisher = checked(await db.from("prephub_publisher_settings").select("business_name,mailing_address").eq("id",true).single());
    const api = Deno.env.get("RESEND_API_KEY");
    if (!api||!publisher.mailing_address?.trim()) throw Error("Email sender unavailable");
    const unsubscribe = new URL(project+"/functions/v1/webinar-public");
    unsubscribe.search=new URLSearchParams({action:"unsubscribe",email,sig:await signedOptOut(email,serviceKey)}).toString();
    let rendered;
    if (job.event_at) {
      const event = Date.parse(job.event_at);
      const invite = await monthlyInvite(lead.id,event,serviceKey);
      rendered=renderLivePiece("28d",{event,first:lead.first_name,state:lead.nurture_state,photo:MONTHLY_PHOTO,
        register:site+"/webinar/prephub-live/#invite="+encodeURIComponent(invite),unsubscribe:unsubscribe.href});
    } else {
      const redirectTo=site+"/prephub?"+new URLSearchParams({lead:lead.lead_id,score:String(lead.current_readiness_score||0)});
      const {data,error}=await db.auth.admin.generateLink({type:"magiclink",email,options:{redirectTo}});
      if(error||!data.properties?.action_link) throw Error("PREPHUB sign-in link unavailable");
      const login=new URL(data.properties.action_link);
      login.searchParams.set("redirect_to",redirectTo);
      rendered=renderNurtureEmail("manychat-welcome",{...nurtureLeadContext(lead),stage:"new",login:login.href,
        business:publisher.business_name,address:publisher.mailing_address,unsubscribe:unsubscribe.href});
    }
    subject=rendered.subject;
    const settings=checked(await db.from("prephub_autopilot_settings").select("paused").eq("id",true).single());
    if(settings.paused) { await finish("retry"); return; }
    const response=await fetch("https://api.resend.com/emails",{
      method:"POST",signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer "+api,"Content-Type":"application/json","Idempotency-Key":"manychat-"+job.id},
      body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
        to:[email],reply_to:"info@dpahelpcenter.com",subject,html:rendered.html,
        headers:{"List-Unsubscribe":"<"+unsubscribe.href+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}})
    });
    const receipt=await response.json();
    if (!response.ok||!receipt.id) throw Error("Email acceptance unconfirmed");
    await finish("sent",receipt.id);
  } catch {
    // The durable lease allows the worker to retry if the provider or database is unavailable.
    await finish("retry");
  }
}

async function sweep() {
  const jobs = checked(await db.rpc("manychat_claim_mail")) as Mail[];
  const sends=await Promise.allSettled(jobs.map(sendMail));
  if(sends.some(result=>result.status==="rejected")) console.error("One or more ManyChat email jobs will be retried.");
  return jobs.length;
}

Deno.serve(async (req:Request)=>{
  const receivedAt=Date.now();
  const request=crypto.randomUUID();
  const worker=new URL(req.url).searchParams.get("worker")==="1";
  try {
    if (req.method!=="POST") return await fail(request,405,"method","Use POST.");
    if (worker) {
      const expected=checked(await db.rpc("prephub_autopilot_secret"));
      const supplied=req.headers.get("X-DPA-Worker")||"";
      if (!expected||supplied.length>128||await digest(supplied)!==await digest(expected))
        return await fail(request,401,"unauthorized_worker","Unauthorized.");
      return json({ok:true,claimed:await sweep()});
    }
    const supplied=req.headers.get("X-DPA-Secret")||"";
    if (!/^[a-f0-9]{64}$/.test(supplied)||!checked(await db.rpc("manychat_authorized",{p_digest:await digest(supplied)}))) {
      return await fail(request,401,"unauthorized","Invalid X-DPA-Secret.");
    }
    const raw=await req.text();
    if (raw.length>8192) return await fail(request,400,"payload_too_large","JSON must be 8 KB or smaller.");
    let lead;
    try { lead=normalizeManyChat(JSON.parse(raw),receivedAt); }
    catch (error) {
      return await fail(request,400,"invalid_payload",error instanceof SyntaxError ? "Send valid JSON." : (error as Error).message);
    }
    const result=checked(await db.rpc("manychat_upsert",{
      p_request:request,p_lead:lead,p_event:lead.interest==="live"?new Date(nextPrepHubWebinar()).toISOString():null
    }));
    if (result.conflict) return json({ok:false,error:"Contact identifiers conflict with a saved record. Ask the Manager to review.",request_id:request},409);
    if (!lead.is_test) EdgeRuntime.waitUntil(sweep().catch(()=>console.error("ManyChat mail remains queued",request)));
    return json(result);
  } catch {
    console.error("ManyChat request failed",request);
    return await fail(request,503,"temporarily_unavailable","Lead capture is temporarily unavailable. Retry this request.");
  }
});
