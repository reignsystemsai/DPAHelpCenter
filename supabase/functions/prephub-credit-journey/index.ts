import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { planCreditJourney } from "../_shared/credit-journey-plan.mjs";
import { creditRpc, latestCreditJob, sendCreditEmail } from "../_shared/credit-journey-send.ts";

const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});

async function sweep() {
  let after=null;
  for(let page=0;page<10;page++){
    const leads=await creditRpc(db,"facts",{p_after:after});
    for(const lead of leads){
      const jobs=planCreditJourney(lead,Date.now()).map(item=>({...item,due:new Date(item.due).toISOString(),expires:new Date(item.expires).toISOString()}));
      if(!jobs.length)continue;
      const path=lead.events.filter((event:any)=>event.kind==="path").at(-1)?.data;
      const date=path?.check_back;
      await creditRpc(db,"queue",{p_lead:lead.id,p_jobs:jobs,p_context:{
        chosen_plan:path?.plan||lead.chosen_plan||null,
        check_back_date:date?new Intl.DateTimeFormat("en-US",{month:"long",day:"numeric",timeZone:"UTC"}).format(new Date(date)):null,
      }});
    }
    if(leads.length<100)break;
    after=leads.at(-1).id;
  }

  let processed=0;
  for(let batch=0;batch<6;batch++){
  const jobs=await creditRpc(db,"claim");
  processed+=jobs.length;
  for(const claimed of jobs){
    const id=claimed.id;
    const finish=(status:string)=>creditRpc(db,"finish",{p_id:id,p_status:status});
    try{
      const job=await latestCreditJob(db,id);
      if(!job){await finish("blocked");continue;}
      if(job.channel!=="email"){
        if(!await creditRpc(db,"bridge",{p_job:id}))await finish("blocked");
        continue;
      }
      const result=await sendCreditEmail(db,job);
      await new Promise(resolve=>setTimeout(resolve,650));
      if(result&&typeof result==="object")await creditRpc(db,"defer",{p_job:id});
      else if(!result)await finish("blocked");
    }catch(error){
      console.error("Credit Journey dispatch",id,error instanceof Error?error.message:"Unknown error");
      await finish("uncertain");
    }
  }
  if(jobs.length<8)break;
  }
  return {processed};
}

Deno.serve(async req=>{
  if(req.method!=="POST")return response({error:"Method unavailable"},405);
  const {data,error}=await db.rpc("prephub_autopilot_secret");
  const header=req.headers.get("x-worker-secret")||"";
  if(error||!data||!header)return response({error:"Access required"},401);
  let difference=header.length^data.length;
  for(let i=0;i<Math.max(header.length,data.length);i++)difference|=(header.charCodeAt(i)||0)^(data.charCodeAt(i)||0);
  if(difference)return response({error:"Access required"},401);
  try{return response(await sweep());}
  catch(error){console.error("Credit Journey sweep failed",error);return response({error:"Worker unavailable"},503);}
});
