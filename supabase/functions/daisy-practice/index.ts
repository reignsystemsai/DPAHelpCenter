import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { db, manager } from "../_shared/prephub-data.ts";
import { prepareScriptSequence } from "../_shared/call-scripts.ts";
import { readCallerSettings } from "../_shared/caller-settings.ts";

const providers={
  inbound:"https://helux-ai-inbound-calls.onrender.com",
  outbound:"https://helux-ai-workforce.onrender.com",
};
const headers={"Access-Control-Allow-Origin":"https://www.dpahelpcenter.com",
  "Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type",
  "Content-Type":"application/json","Cache-Control":"no-store"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
const text=(value:unknown,limit=100)=>String(value??"").trim().slice(0,limit);
const ids=/^[a-f0-9-]{36}$/i;
const ownerCandidate=(row:any)=>({owner_test_candidate:!!row?.payload?.owner_fixture_id});
const testLeadFilter="lead_id.ilike.DPA-MC-TEST-%,lead_id.ilike.DPA-TEST-%,assessment->>is_test.eq.true";
const selectLead="id,lead_id,first_name,nurture_state,current_readiness_score,focus_areas,claimed_at";
const cleanCaller=(value:unknown)=>{
  const input=text(value,1600);
  return /\b\d{3}-\d{2}-\d{4}\b|\b\d{10,19}\b|\b(?:ssn|social security|income|salary|i make|i earn|account number)\b.{0,45}(?:\d|thousand|hundred)/i.test(input)
    ? "[Private financial details omitted]" : input;
};
function take<T>(response:{data:T,error:unknown}) {
  if(response.error)throw Error("Practice data is unavailable.");
  return response.data;
}
function sharedSecret(expected:string,supplied:string) {
  if(!expected||!supplied||supplied.length>300)return false;
  let different=expected.length^supplied.length;
  for(let i=0;i<Math.max(expected.length,supplied.length);i++)different|=(expected.charCodeAt(i)||0)^(supplied.charCodeAt(i)||0);
  return different===0;
}
const ownerTestPhone="+16892828783";
const sessionFields="id,mode,label,created_at,updated_at,test_only,verdict,notes,ended,turns";
async function providerTurn(row:any) {
  const secret=Deno.env.get("HELUX_API_KEY");
  if(!secret)throw Error("Daisy practice provider is unavailable.");
  const host=providers[row.mode as keyof typeof providers];
  const {owner_fixture_id: _ownerFixture,...practicePayload}=row.payload;
  const response=await fetch(host+"/api/v1/manager/text-practice",{
    method:"POST",headers:{"Content-Type":"application/json","x-helux-key":secret},signal:AbortSignal.timeout(25000),
    body:JSON.stringify({mode:row.mode,test_only:true,payload:practicePayload,
      stage:row.stage,program_questions:row.program_questions,
      history:row.turns.filter((turn:any)=>turn.role!=="system")})
  });
  const result=await response.json();
  if(!response.ok||!result.ok||result.test_only!==true)throw Error("Daisy practice provider did not complete the turn.");
  return result;
}
async function appendReply(client:any,row:any) {
  let result:any;
  try{result=await providerTurn(row);}
  catch {
    result={text:"Daisy’s practice response was unavailable. You can continue the test or save a note.",actions:[],stage:row.stage};
  }
  const turns=[...row.turns,{role:"assistant",text:text(result.text,3000),actions:(result.actions||[]).map((value:any)=>text(value,150)).slice(0,10),
    at:new Date().toISOString()}];
  return take(await client.from("daisy_text_practice_sessions").update({
    turns,revision:row.revision+1,stage:text(result.stage,80)||row.stage,ended:result.ended===true,
    program_questions:Math.min(2,Math.max(row.program_questions,Number(result.program_questions)||0)),updated_at:new Date().toISOString()
  }).eq("id",row.id).eq("revision",row.revision).select(sessionFields).maybeSingle());
}

Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  const client=db();
  if(req.method==="GET"){
    if(!sharedSecret(Deno.env.get("HELUX_API_KEY")||"",req.headers.get("x-helux-key")||""))return json({error:"Unauthorized."},401);
    const state=new URL(req.url).searchParams.get("state");
    if(!["FL","GA"].includes(state||""))return json({error:"Choose FL or GA."},400);
    const programs=take(await client.from("daisy_program_knowledge").select("*").eq("state",state).order("slug"));
    return json({ok:true,programs});
  }
  if(req.method!=="POST")return json({error:"Use POST."},405);
  let member:any;
  try{member=await manager(client,req);}catch{return json({error:"Sign in to the Manager."},401);}
  try{
    const body=await req.json(),operation=body.operation;
    if(operation==="config"){
      const [leads,scripts,sessions]=await Promise.all([
        client.from("prephub_leads").select(selectLead).or(testLeadFilter).limit(60),
        client.from("daisy_call_scripts").select("id,script_number,title,version").eq("direction","outbound")
          .is("archived_at",null).is("deleted_at",null).order("script_number").limit(120),
        client.from("daisy_text_practice_sessions").select("id,mode,label,created_at,verdict").eq("owner_id",member.user_id)
          .order("created_at",{ascending:false}).limit(40)
      ].map(async query=>take(await query)));
      return json({ok:true,leads,scripts,sessions});
    }
    if(operation==="start"){
      const mode=body.mode;
      if(mode!=="inbound"&&mode!=="outbound")return json({error:"Choose inbound or outbound."},400);
      const recent=take(await client.from("daisy_text_practice_sessions").select("id").eq("owner_id",member.user_id)
        .gte("created_at",new Date(Date.now()-60000).toISOString()).limit(5));
      if(recent.length>=5)return json({error:"Wait a minute before starting another test."},429);
      const state=["FL","GA"].includes(body.state)?body.state:"";
      const name=text(body.first_name,40)||"Avery";
      const score=body.score===""||body.score==null?0:Number(body.score);
      if(!/^[\p{L}][\p{L} .’-]{0,39}$/u.test(name)||!Number.isInteger(score)||score<0||score>100)
        return json({error:"Use a fake first name and an optional whole-number readiness score from 0 to 100."},400);

      let payload:any={first_name:name,state};
      let label=mode==="inbound"?"Inbound practice":"Outbound · "+name;
      if(mode==="outbound"){
        if(!ids.test(text(body.script_id)))return json({error:"Choose an outbound script."},400);
        let lead:any={first_name:name,focus_areas:[],nurture_state:state,current_readiness_score:score};
        if(body.lead_id){
          lead=take(await client.from("prephub_leads").select(selectLead).eq("lead_id",text(body.lead_id)).or(testLeadFilter).maybeSingle());
          if(!lead)return json({error:"Choose a marked test lead."},400);
        }
        const saved=take(await client.from("daisy_call_scripts").select("*").eq("id",body.script_id).eq("direction","outbound")
          .is("archived_at",null).is("deleted_at",null).maybeSingle());
        if(!saved)return json({error:"That outbound script is unavailable."},400);
        const [script,settings,nextTask,operation,application]=await Promise.all([
          prepareScriptSequence(client,saved,lead),readCallerSettings(client),
          lead.id?client.from("preparation_tasks").select("task_key").eq("lead_id",lead.id).eq("completed",false)
            .order("position").limit(1).maybeSingle():Promise.resolve({data:null,error:null}),
          lead.id?client.from("lead_operations").select("app_started,department_status").eq("lead_id",lead.id)
            .maybeSingle():Promise.resolve({data:null,error:null}),
          lead.id?client.from("prephub_applications").select("lead_id").eq("lead_id",lead.id)
            .maybeSingle():Promise.resolve({data:null,error:null}),
        ]);
        const savedOperation=take(operation);
        const savedApplication=take(application);
        const fakeSection=["credit","dti","job","taxes","documents","savings"].includes(body.fake_section)?body.fake_section:null;
        const fakeStage=["started","connected"].includes(body.fake_stage)?body.fake_stage:"";
        // Synthetic recipient context only. No phone, email, CRM records, or production action ID.
        payload={lead_id:"DPA-TEXT-TEST",
          ...(lead.id&&lead.current_readiness_score===100&&member.role==="owner"?{owner_fixture_id:lead.id}:{}),first_name:text(lead.first_name,40)||name,state:lead.nurture_state||state,test_only:true,
          script:script.content,script_sources:script.sources,
          prephub_snapshot:{logged_in:lead.id?!!lead.claimed_at:null,current_score:lead.current_readiness_score,next_section:lead.id ? take(nextTask)?.task_key||null : fakeSection,
            email_allowed:true,sms_allowed:true,
            application_started:lead.id ? savedOperation?.app_started===true||!!savedApplication : !!fakeStage,
            doug_connected:lead.id ? !!savedOperation?.department_status?.prep_fields?.doug_connected_at : fakeStage==="connected" },preparation_areas:script.areas,preparation_sections:script.sections||[],
          preparation_context:{intake:{first_name:text(lead.first_name,40)||name,state:lead.nurture_state||state,
            current_readiness_score:lead.current_readiness_score,focus_areas:lead.focus_areas||[]}},caller_settings:{version:settings.version,settings:settings.settings}};
        label="Outbound · "+payload.first_name+" · #"+saved.script_number+" "+saved.title;
      }
      const row=take(await client.from("daisy_text_practice_sessions").insert({mode,label,owner_id:member.user_id,payload}).select("*").single());
      const session=await appendReply(client,row);
      return json({ok:true,session:{...session,...ownerCandidate(row)}});
    }
    if(!ids.test(text(body.id)))return json({error:"Choose a test session."},400);
    const row=take(await client.from("daisy_text_practice_sessions").select("*").eq("id",body.id)
      .eq("owner_id",member.user_id).maybeSingle());
    if(!row)return json({error:"Test session not found."},404);
    if(operation==="owner_call_status"||operation==="start_owner_call"){
      if(member.role!=="owner"||row.mode!=="outbound"||!row.payload.owner_fixture_id)
        return json({error:"This practice is not an owner TestRun100 rehearsal."},403);
      if(operation==="owner_call_status"){
        const call=take(await client.from("daisy_crm_actions").select("status,result").eq("id",row.id)
          .eq("created_by",member.user_id).eq("payload->>owner_test","true").maybeSingle());
        return json({ok:true,call});
      }
      if(row.verdict!=="pass"||body.confirmation!=="Call only the approved owner test line")
        return json({error:"A passing TestRun100 practice and explicit call confirmation are required."},403);
      const key=Deno.env.get("HELUX_API_KEY");
      if(!key)return json({error:"The owner test call provider is unavailable."},503);
      const brief=row.payload.script;
      if(!brief?.objective||!brief?.opening||!brief?.key_points?.length)
        return json({error:"The rehearsal script is incomplete."},422);
      const reserved=take(await client.rpc("daisy_reserve_owner_test_call",{p_session:row.id,p_owner:member.user_id}));
      if(!reserved)return json({error:"The owner test call could not be authorized, or this practice already has a call."},409);
      try{
        const response=await fetch(providers.outbound+"/api/v1/manager/calls",{
          method:"POST",redirect:"error",headers:{"Content-Type":"application/json","x-helux-key":key},
          signal:AbortSignal.timeout(26000),
          body:JSON.stringify({
            action_id:reserved.id,lead_id:reserved.lead_id,first_name:reserved.first_name,state:reserved.state,
            phone:ownerTestPhone,owner_test:true,owner_authorized:true,permission_verified:true,
            requested_by:member.user_id,script:brief,script_sources:row.payload.script_sources,
            caller_settings:row.payload.caller_settings,
            callback_url:"https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/manager-daisy-call-result",
          }),
        });
        const result=await response.json();
        if(!response.ok||result.ok!==true)throw Error("Owner provider did not confirm the call");
        return json({ok:true,call:{status:result.status}});
      }catch{
        await client.from("daisy_crm_actions").update({status:"needs_review"})
          .eq("id",row.id).eq("status","executing");
        return json({error:"Owner test dispatch unconfirmed. Check its status before making any new request."},503);
      }
    }
    if(operation==="session"){
      const {payload,owner_id,...session}=row;
      return json({ok:true,session:{...session,...ownerCandidate(row)}});
    }
    if(operation==="notes"){
      const verdict=text(body.verdict);
      if(!["pending","pass","fail"].includes(verdict))return json({error:"Choose a test result."},400);
      const session=take(await client.from("daisy_text_practice_sessions").update({verdict,notes:cleanCaller(body.notes),updated_at:new Date().toISOString()})
        .eq("id",row.id).eq("owner_id",member.user_id).select(sessionFields).single());
      return json({ok:true,session:{...session,...ownerCandidate(row)}});
    }
    if(operation==="turn"){
      const message=cleanCaller(body.message);
      if(!message||row.ended||row.turns.length>=42)return json({error:"Enter a message in an open test session."},400);
      if(row.turns.at(-1)?.role==="user")return json({error:"A turn is already being processed. Reload this session shortly."},409);
      const claim=take(await client.from("daisy_text_practice_sessions").update({
        turns:[...row.turns,{role:"user",text:message,at:new Date().toISOString()}],revision:row.revision+1,updated_at:new Date().toISOString()
      }).eq("id",row.id).eq("owner_id",member.user_id).eq("revision",row.revision).select("*").maybeSingle());
      if(!claim)return json({error:"This test changed. Reload it before continuing."},409);
      const session=await appendReply(client,claim);
      return json({ok:true,session:{...session,...ownerCandidate(row)}});
    }
    return json({error:"Unknown practice operation."},400);
  }catch(error){
    console.error("Daisy practice request failed",error instanceof Error?error.message:"unknown");
    return json({error:"Daisy practice could not complete this request."},503);
  }
});
