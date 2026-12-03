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

async function twilioResource(route:string) {
  const account=Deno.env.get("TWILIO_ACCOUNT_SID"), token=Deno.env.get("TWILIO_AUTH_TOKEN");
  if(!account||!token)return null;
  const response=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+account+"/"+route,{
    headers:{Authorization:"Basic "+btoa(account+":"+token)},signal:AbortSignal.timeout(8000)
  });
  if(!response.ok)return {provider_status:response.status};
  return await response.json();
}

async function twilioCall(sid:string) {
  if(!/^CA[0-9a-f]{32}$/i.test(sid))return {};
  const [call,recordings]=await Promise.allSettled([twilioResource("Calls/"+sid+".json"),
    twilioResource("Calls/"+sid+"/Recordings.json?PageSize=20")]);
  const current=call.status==="fulfilled"?call.value:null;
  const audio=recordings.status==="fulfilled"?recordings.value:null;
  const count=Array.isArray(audio?.recordings)?audio.recordings.length:null;
  return {
    twilio_status:current?.status||null,twilio_direction:current?.direction||null,
    twilio_started_at:current?.start_time||null,twilio_ended_at:current?.end_time||null,
    duration_seconds:/^\d+$/.test(current?.duration ?? "")?Number(current.duration):null,
    recording_count:count,twilio_connected:!!current?.sid
  };
}

async function auditTestCall(body:any) {
  const number=String(body.phone||""),time=Date.parse(body.time);
  if(!/^\+1\d{10}$/.test(number)||!Number.isFinite(time))return json({error:"Phone and timestamp required."},400);
  const query=new URLSearchParams({To:number,PageSize:"30"});
  const found=await twilioResource("Calls.json?"+query);
  if(!found)return json({ok:false,configured:false});
  if(found.provider_status)return json({ok:false,configured:true,provider_status:found.provider_status});
  const nearby=(found.calls||[]).filter((call:any)=>Math.abs(Date.parse(call.start_time||call.date_created)-time)<20*60000);
  const result=[];
  for(const call of nearby){
    const assigned=typeof call.from==="string"&&/^\+1\d{10}$/.test(call.from)
      ?await twilioResource("IncomingPhoneNumbers.json?"+new URLSearchParams({PhoneNumber:call.from,PageSize:"1"})):null;
    result.push({
      direction:call.direction,status:call.status,from:call.from,started_at:call.start_time,
      duration_seconds:call.duration,from_number_in_configured_account:assigned?.incoming_phone_numbers?.some((row:any)=>row.phone_number===call.from)??null
    });
  }
  return json({ok:true,configured:true,matches:result});
}

async function inboundDetails(providerId:string) {
  if(!/^INBOUND-[A-Z0-9-]{1,80}$/i.test(providerId)) return json({error:"No inbound provider record is linked."},404);
  const key=Deno.env.get("HELUX_API_KEY");
  if(!key)return json({error:"Helux connection unavailable."},503);
  const reply=await fetch("https://helux-ai-inbound-calls.onrender.com/api/v1/calls/"+encodeURIComponent(providerId),
    {headers:{"x-helux-key":key},signal:AbortSignal.timeout(18000)});
  if(!reply.ok)return json({error:"Helux could not return the call detail.",provider_status:reply.status},502);
  const {call}=await reply.json();
  const twilio=await twilioCall(String(call?.twilio_call_sid||""));
  const attempts=Array.isArray(call?.attempt_records)?call.attempt_records:[];
  const m=attempts.findLast((row:any)=>Number.isFinite(row.duration_seconds));
  const transcript=Array.isArray(call?.transcript)?call.transcript.map((line:any)=>({
    role:["lead","caller","user","client"].includes(line.role||line.speaker)?"client":"assistant",
    text:String(line.text||line.transcript||line.content||"")
  })):call?.transcript?[{role:"provider",text:String(call.transcript)}]:[];
  return json({ok:true,result:{
    ...twilio,transcript,provider_call_status:call?.status??null, outcome:call?.result?.final_outcome||call?.outcome||null,
    summary:call?.summary||call?.result?.call_summary||null,started_at:call?.started_at,completed_at:call?.completed_at,
    doug_transfer_status:call?.result?.doug_transfer_status||null,
    doug_transfer_answered_at:call?.result?.doug_transfer_answered_at||null,
    daisy_dropped_at:call?.result?.daisy_dropped_at||null,
    doug_transfer_seconds:call?.result?.doug_transfer_seconds??null,
    duration_seconds:twilio.duration_seconds??m?.duration_seconds??null,disconnect_reason:m?.disconnect_reason||null,
    recording_status:twilio.recording_count?"Twilio recording found":call?.result?.recording_url?"provider recording referenced":twilio.recording_count===0?"no Twilio recordings on this call leg":"no recording link reported"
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
    if(body.action==="twilio_test_audit"&&audit)return await auditTestCall(body);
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
