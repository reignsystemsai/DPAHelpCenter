import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.112.3";

const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const headers={"Access-Control-Allow-Origin":"https://www.dpahelpcenter.com","Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Cache-Control":"no-store"};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers});
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function timingSafe(a:string,b:string){
  let diff=a.length^b.length;
  for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);
  return diff===0;
}

async function inboundDetails(providerId:string) {
  if(!/^INBOUND-[A-Z0-9-]{1,80}$/i.test(providerId)) return json({error:"No inbound provider record is linked."},404);
  const key=Deno.env.get("HELUX_API_KEY");
  if(!key)return json({error:"Helux connection unavailable."},503);
  const reply=await fetch("https://helux-ai-inbound-calls.onrender.com/api/v1/calls/"+encodeURIComponent(providerId),
    {headers:{"x-helux-key":key},signal:AbortSignal.timeout(18000)});
  if(!reply.ok)return json({error:"Helux could not return the call detail.",provider_status:reply.status},502);
  const {call}=await reply.json();
  const attempts=Array.isArray(call?.attempt_records)?call.attempt_records:[];
  const m=attempts.findLast((row:any)=>Number.isFinite(row.duration_seconds));
  const transcript=Array.isArray(call?.transcript)?call.transcript.map((line:any)=>({
    role:["lead","caller","user","client"].includes(line.role||line.speaker)?"client":"assistant",
    text:String(line.text||line.transcript||line.content||"")
  })):call?.transcript?[{role:"provider",text:String(call.transcript)}]:[];
  return json({ok:true,result:{
    transcript,call_status:call?.status??null, outcome:call?.result?.final_outcome||call?.outcome||null,
    summary:call?.summary||call?.result?.call_summary||null,started_at:call?.started_at,completed_at:call?.completed_at,
    duration_seconds:m?.duration_seconds??null,disconnect_reason:m?.disconnect_reason||null,
    recording_status:call?.result?.recording_url?"provider recording referenced":"no recording link reported"
  }});
}

Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{headers});
  if(req.method!=="POST")return json({error:"Use POST."},405);
  try{
    const audit=req.headers.get("x-worker-secret");
    if(audit) {
      const {data:secret}=await db.rpc("prephub_autopilot_secret");
      if(!secret||!timingSafe(audit,secret))return json({error:"Unauthorized"},401);
    } else {
      const token=req.headers.get("Authorization")?.replace(/^Bearer /i,"");
      if(!token)return json({error:"Sign in required."},401);
      const {data:{user},error}=await db.auth.getUser(token);
      if(error||!user)return json({error:"Sign in required."},401);
      const member=await db.from("manager_members").select("role").eq("user_id",user.id).eq("active",true).maybeSingle();
      if(member.data?.role!=="owner")return json({error:"Manager owner access required."},403);
    }
    const body=await req.json();
    if(body.action==="inbound_detail") {
      if(!uuid.test(body.id||""))return json({error:"Call not found."},404);
      const {data,error}=await db.from("lead_communications").select("provider_message_id")
        .eq("channel","call").eq("provider","helux").eq("id",body.id).maybeSingle();
      if(error||!data)return json({error:"Call not found."},404);
      return await inboundDetails(data.provider_message_id);
    }
    if(body.action!=="list")return json({error:"Unknown action."},400);
    const before=body.cursor;
    if(before&&(!Number.isFinite(Date.parse(before.time))||!uuid.test(before.id||"")))return json({error:"Invalid cursor."},400);
    const size=50;
    const {data,error}=await db.rpc("prephub_call_history_page",{p_before:before?.time||null,p_before_id:before?.id||null,p_limit:size+1});
    if(error)throw error;
    const rows=data.slice(0,size),last=rows.at(-1);
    return json({ok:true,calls:rows.map((row:any)=>row.record),
      cursor:data.length>size&&last?{time:last.call_time,id:last.call_id}:null});
  }catch{
    return json({error:"Call history is temporarily unavailable."},503);
  }
});
