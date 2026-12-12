import {createClient} from "npm:@supabase/supabase-js@2.112.3";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const db = createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",{auth:{persistSession:false}});
const env = (key:string) => Deno.env.get(key)?.trim() ?? "";
const reply = (body:unknown,status=200) => Response.json(body,{status,headers:{"Cache-Control":"no-store"}});

function same(a:string,b:string) {
  let result=a.length^b.length;
  for(let i=0;i<Math.max(a.length,b.length);i++)result|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);
  return result===0;
}

async function rpc(name:string,args:Record<string,unknown>={}) {
  const {data,error}=await db.rpc(name,args);
  if(error)throw Error(name+":"+error.code);
  return data;
}

type Notice = {
  id:string; lease_id:string; code:string; worker:string; task_key:string; summary:string; event_key:string;
  kind:"initial"|"reminder";
};

const terminalStatuses = new Set(["sent","failed","uncertain","suppressed"]);

async function dispatchNotice() {
  const alertsKey=env("BUSINESS_ALERTS_INGEST_KEY");
  if(!alertsKey)return reply({error:"Business Alerts is not configured"},503);
  const notice:Notice|null=await rpc("doug_approval_notice_claim");
  if(!notice)return reply({claimed:false});
  const current=await rpc("doug_approval_worker_status",{p_worker:notice.worker,p_task_key:notice.task_key});
  if(current?.decision!=="PENDING"){
    await rpc("doug_approval_notice_finish",{p_id:notice.id,p_kind:notice.kind,p_lease:notice.lease_id,p_outcome:"suppressed"});
    return reply({claimed:true,outcome:"suppressed"});
  }
  const response=await fetch(url+"/functions/v1/doug-business-alerts",{
    method:"POST",
    headers:{"Content-Type":"application/json","x-business-alerts-key":alertsKey},
    body:JSON.stringify({
      kind:"approval_needed",
      event_key:notice.event_key,
      source:notice.kind==="initial"?"Doug Approvals":"Doug Approvals reminder",
      summary:notice.summary,
      next_step:"Reply YES "+notice.code+" or NO "+notice.code+".",
    }),
    signal:AbortSignal.timeout(9000),
  }).catch(()=>null);
  const result=response?.ok?await response.json().catch(()=>null):null;
  const outcome=result?.sms_status==="blocked"?"suppressed":result?.sms_status;
  if(!terminalStatuses.has(outcome)){
    // A timed-out transport can be recovered by retrying the same #317 event key after its lease.
    return reply({claimed:true,pending:true},202);
  }
  await rpc("doug_approval_notice_finish",{p_id:notice.id,p_kind:notice.kind,p_lease:notice.lease_id,p_outcome:outcome});
  return reply({claimed:true,outcome});
}

Deno.serve(async(request)=>{
  if(request.method!=="POST")return reply({error:"Use POST"},405);
  if(Number(request.headers.get("content-length"))>4096)return reply({error:"Payload too large"},413);
  try {
    const body=await request.text();
    if(body.length>4096)return reply({error:"Payload too large"},413);
    const input=JSON.parse(body);
    const supplied=request.headers.get("x-worker-secret")??"";
    if(input.action==="dispatch_notices"){
      const key=env("DOUG_APPROVAL_NOTICE_WORKER_SECRET");
      if(key.length<32||!same(supplied,key))return reply({error:"Unauthorized"},401);
      return await dispatchNotice();
    }
    const worker=request.headers.get("x-approval-worker")??"";
    if(!/^[a-z][a-z0-9_-]{1,31}$/.test(worker))return reply({error:"Unauthorized"},401);
    const configured=JSON.parse(env("DOUG_APPROVAL_WORKER_KEYS")||"{}");
    const key=Object.hasOwn(configured,worker)?configured[worker]:undefined;
    if(typeof key!=="string"||key.length<32||!same(supplied,key))return reply({error:"Unauthorized"},401);

    switch(input.action){
      case "request": return reply({approval:await rpc("doug_approval_create",{p_worker:worker,
        p_task_key:input.task_key,p_action:input.business_action,p_summary:input.summary})});
      case "status": return reply({approval:await rpc("doug_approval_worker_status",{p_worker:worker,p_task_key:input.task_key})});
      case "claim": return reply({continuation:await rpc("doug_approval_worker_claim",{p_worker:worker})});
      case "finish": return reply({recorded:await rpc("doug_approval_worker_finish",{p_worker:worker,
        p_id:input.approval_id,p_lease:input.lease_id,p_outcome:input.outcome})});
      default:return reply({error:"Unknown action"},400);
    }
  }catch{return reply({error:"Approval request could not be processed"},503);}
});
