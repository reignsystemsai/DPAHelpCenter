import { spaceText } from "../../../manager/text-spacing.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";

const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {auth:{persistSession:false}});
const anonymousKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const sender = "+18333028953";
const allowedOrigins = new Set(["https://dpahelpcenter.com","https://www.dpahelpcenter.com"]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

Deno.serve(async req => {
  const origin = req.headers.get("origin");
  const headers = {"Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods":"POST, OPTIONS", ...(origin && allowedOrigins.has(origin) ? {"Access-Control-Allow-Origin":origin} : {})};
  const reply = (body:unknown,status=200) => Response.json(body,{status,headers});
  if (origin && !allowedOrigins.has(origin)) return reply({error:"Production Manager origin required"},403);
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers});
  if (req.method !== "POST") return reply({error:"POST required"},405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply({error:"Manager sign-in required"},401);
  const caller = createClient(url,anonymousKey,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
  const {data:{user}} = await caller.auth.getUser();
  if (!user) return reply({error:"Manager sign-in required"},401);

  const body = await req.json().catch(()=>null);
  if (!body || !uuid.test(body.lead) || !uuid.test(body.request) || (body.agent !== null && !uuid.test(body.agent)))
    return reply({error:"Invalid assignment"},400);

  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN")?.trim();
  const {data:config} = await db.rpc("prephub_sms_config");
  const account = (config?.account || Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim();
  if (body.agent && (!authToken || !/^AC[0-9a-f]{32}$/i.test(account))) return reply({error:"DPA texting is unavailable"},503);
  const {data:id,error} = await caller.rpc("manager_prephub_assign",
    {p_lead:body.lead,p_agent:body.agent,p_track:body.track,p_request:body.request});
  if (error) return reply({error:error.code==="42501"?"Manager access required":"Assignment could not be saved"},error.code==="42501"?403:400);
  if (!id) return reply({status:"saved"});
  const {data:job,error:claimError} = await db.rpc("prephub_assignment_text_claim",{p_id:id});
  if (claimError) return reply({status:"queued",message:"Assignment saved. The text is still queued."});
  if (!job) return reply({status:"already processed"});
  let state = "uncertain";
  let sid:string|null = null;
  try {
    const sent = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,{
      method:"POST",
      headers:{Authorization:`Basic ${btoa(account+":"+authToken)}`},
      body:new URLSearchParams({From:sender,To:job.phone,Body:spaceText(job.body)}),
      signal:AbortSignal.timeout(8000)
    });
    if (sent.ok) {
      const result = await sent.json();
      if (typeof result.sid === "string" && /^SM[0-9a-f]{32}$/i.test(result.sid)) {state="sent";sid=result.sid;}
    } else if (sent.status < 500) state="failed";
  } catch {
    // A timeout can follow provider acceptance. Keep the claim so a retry cannot send twice.
  }
  const {error:finishError} = await db.rpc("prephub_assignment_text_finish",{p_id:id,p_state:state,p_sid:sid});
  return reply({status:finishError?"uncertain":state});
});
