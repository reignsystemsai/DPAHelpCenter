import {RcsSetupError,findApprovalRcsReceipt,readApprovalRcsMessage,setupApprovalRcs} from "./twilio-rcs-setup.mjs";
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

async function sha256(value:string) {
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,"0")).join("");
}

async function rpc(name:string,args:Record<string,unknown>={}) {
  const {data,error}=await db.rpc(name,args);
  if(error)throw Error(name+":"+error.code);
  return data;
}

type Notice = {
  id:string; lease_id:string; code:string; worker:string; task_key:string; summary:string; event_key:string;
  kind:"initial"|"completion"; tap_token:string; job_outcome?:"completed"|"failed"|"blocked";
};

const tapOrigin = "https://www.dpahelpcenter.com";
const terminalStatuses = new Set(["sent","failed","uncertain","suppressed"]);

async function dispatchNotice(alertsKey:string) {
  if(!alertsKey)return reply({error:"Business Alerts is not configured"},503);
  const readiness=await fetch(url+"/functions/v1/doug-business-alerts",{
    method:"POST",headers:{"Content-Type":"application/json","x-business-alerts-key":alertsKey},
    body:'{"action":"approval_dispatch_check"}',signal:AbortSignal.timeout(3500),
  }).catch(()=>null);
  if(!readiness?.ok)return reply({error:"Approval text deployment is not ready"},503);
  const notice:Notice|null=await rpc("doug_approval_notice_claim");
  if(!notice)return reply({claimed:false});
  const initial=notice.kind==="initial";
  const current=initial?await rpc("doug_approval_worker_status",{p_worker:notice.worker,p_task_key:notice.task_key}):null;
  if(initial&&current?.decision!=="PENDING"){
    await rpc("doug_approval_notice_finish",{p_id:notice.id,p_kind:notice.kind,p_lease:notice.lease_id,p_outcome:"suppressed"});
    return reply({claimed:true,outcome:"suppressed"});
  }
  if(initial&&!/^[A-Za-z0-9_-]{22}$/.test(notice.tap_token))return reply({error:"Approval link unavailable"},503);
  const response=await fetch(url+"/functions/v1/doug-business-alerts",{
    method:"POST",
    headers:{"Content-Type":"application/json","x-business-alerts-key":alertsKey},
    body:JSON.stringify({
      kind:initial?"approval_needed":notice.job_outcome,
      urgency:initial?"critical":undefined,
      event_key:notice.event_key,
      source:"Doug Approvals",
      summary:notice.summary,
      next_step:initial?"Review this approval in Lifestyle 6.":"See the job in Business Alerts.",
      approval_transport:initial&&notice.worker==="browser"?"sms_link":undefined,
      approval_link:initial?tapOrigin+"/a/#"+notice.tap_token:undefined,
    }),
    signal:AbortSignal.timeout(21000),
  }).catch(()=>null);
  const result=response?.ok?await response.json().catch(()=>null):null;
  const outcome=["blocked","logged"].includes(result?.sms_status)?"suppressed":
    result?.log==="duplicate"&&result.sms_status==="sending"?"uncertain":result?.sms_status;
  if(!terminalStatuses.has(outcome)){
    // A timed-out transport can be recovered by retrying the same #317 event key after its lease.
    return reply({claimed:true,pending:true},202);
  }
  await rpc("doug_approval_notice_finish",{p_id:notice.id,p_kind:notice.kind,p_lease:notice.lease_id,p_outcome:outcome});
  return reply({claimed:true,outcome});
}

function approvalTapPage(head=false) {
  const nonce=crypto.randomUUID();
  const page='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Doug Approvals</title><style>body{font:17px system-ui;background:#10151e;color:white;margin:0}' +
    'main{max-width:36rem;margin:10vh auto;padding:1.25rem}form:not([hidden]){display:grid;grid-template-columns:1fr 1fr;gap:.75rem}' +
    'button,a{font:700 1.25rem system-ui;display:inline-block;padding:1rem;border:2px solid #aaa;border-radius:.75rem;' +
    'background:white;color:#182738;text-align:center;text-decoration:none;min-height:56px;box-sizing:border-box}[hidden]{display:none!important}button:first-child{background:#d9f8eb}</style>' +
    '<main><h1 id="approval-heading">Doug Approvals</h1><p id="approval-message" role="status">Loading approval…</p>' +
    '<form id="approval-choices" hidden><button name="decision" value="YES" type="submit">YES</button>' +
    '<button name="decision" value="NO" type="submit">NO</button></form>' +
    '<a id="google-approval-next" hidden href="https://lifestylesix.com/manager?contacts=approve#google-contacts">Continue to Google Contacts</a></main>' +
    '<script nonce="'+nonce+'">' + approvalTapScript + '</script></html>';
  return new Response(head?null:page,{headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer",
    "X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","X-Robots-Tag":"noindex, nofollow",
    "Content-Security-Policy":"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  }});
}

const approvalTapScript=`(() => {
  const token=location.hash.slice(1);
  history.replaceState(null,"",location.pathname);
  const form=document.getElementById("approval-choices");
  const heading=document.getElementById("approval-heading");
  const message=document.getElementById("approval-message");
  const google=document.getElementById("google-approval-next");
  const buttons=Array.from(form.querySelectorAll("button"));
  if(!/^[A-Za-z0-9_-]{22}$/.test(token)){
    message.textContent="Open the approval link from your text.";
    return;
  }
  let shown=false;
  async function load(decision){
    for(const button of buttons)button.disabled=true;
    try {
      const response=await fetch(location.pathname,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:decision?"tap_decide":"tap_view",token,decision}),cache:"no-store",referrerPolicy:"no-referrer"});
      const {approval}=await response.json();
      if(!approval){
        form.hidden=true;
        message.textContent=response.status>=500?"Approvals are temporarily unavailable.":"This approval link is unavailable. Open a current request in Lifestyle 6.";
        return;
      }
      const pending=approval.decision==="PENDING";
      heading.textContent=pending?"Doug Approvals":"Recorded "+approval.decision;
      message.textContent=approval.summary;
      shown=pending;
      form.hidden=!pending;
      google.hidden=!(approval.google_reconnect&&approval.decision==="YES");
    }catch{
      form.hidden=!shown;
      message.textContent="Connection interrupted. Reopen your approval link to try again.";
    }finally{
      for(const button of buttons)button.disabled=false;
    }
  }
  form.addEventListener("submit",event=>{
    event.preventDefault();
    const decision=event.submitter?.value;
    if(decision==="YES"||decision==="NO")load(decision);
  });
  load();
})();`;

Deno.serve(async(request)=>{
  if(request.method==="GET"||request.method==="HEAD")return approvalTapPage(request.method==="HEAD");
  if(request.method!=="POST")return reply({error:"Use POST"},405);
  if(Number(request.headers.get("content-length"))>4096)return reply({error:"Payload too large"},413);
  try {
    const body=await request.text();
    if(body.length>4096)return reply({error:"Payload too large"},413);
    const input=JSON.parse(body);
    if(input?.action==="tap_view"||input?.action==="tap_decide"){
      const decide=input.action==="tap_decide";
      if(typeof input.token!=="string"||!/^[A-Za-z0-9_-]{22}$/.test(input.token)||
        (decide&&!["YES","NO"].includes(input.decision)))return reply({approval:null},404);
      const args=decide?{p_token:input.token,p_decision:input.decision}:{p_token:input.token};
      const approval=await rpc(decide?"doug_approval_tap_decide":"doug_approval_tap_view",args);
      return Response.json({approval},{status:approval?200:404,headers:{
        "Cache-Control":"no-store","Access-Control-Allow-Origin":tapOrigin,"Vary":"Origin",
      }});
    }
    const supplied=request.headers.get("x-worker-secret")??"";
    if(input.action==="setup_rcs"||input.action==="verify_rcs_test"){
      const setupKey=request.headers.get("x-rcs-setup-key")??"";
      if(!/^[a-f0-9]{64}$/.test(setupKey)||
        !await rpc("doug_approval_rcs_setup_allowed",{p_key_hash:await sha256(setupKey)}))
        return reply({error:"Unauthorized"},401);
      const configuration=await rpc("prephub_sms_config");
      const account=configuration?.account?.trim()||env("TWILIO_ACCOUNT_SID");
      const token=env("TWILIO_AUTH_TOKEN");
      if(!/^AC[0-9a-f]{32}$/i.test(account)||!token)return reply({error:"Twilio credentials unavailable"},503);
      try {
        if(input.action==="verify_rcs_test"){
          if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.approval_id??""))
            return reply({error:"Invalid approval ID"},400);
          const {data,error}=await db.from("doug_business_alerts").select("sms_provider_id,summary,created_at").eq("event_key",
            "doug-approval:"+input.approval_id+":initial").eq("source","Doug Approvals").maybeSingle();
          if(error||!data)return reply({error:"Approval provider submission unavailable"},404);
          if(/^(SM|MM)[0-9a-f]{32}$/i.test(data.sms_provider_id??""))
            return reply(await readApprovalRcsMessage({account,token,messageSid:data.sms_provider_id}));
          const rcs=await rpc("doug_approval_rcs_config");
          if(!/^MG[0-9a-f]{32}$/i.test(rcs?.service??""))return reply({error:"Dedicated RCS service unavailable"},404);
          return reply({matches:await findApprovalRcsReceipt({account,token,approval:data,service:rcs.service})});
        }
        if(!/^XE[0-9a-f]{32}$/i.test(input.sender_sid??""))return reply({error:"Invalid RCS sender SID"},400);
        return reply(await setupApprovalRcs({account,token,senderSid:input.sender_sid,
          webhook:url+"/functions/v1/prephub-sms?action=approval-rcs"}));
      }catch(error){
        if(error instanceof RcsSetupError)return reply({stage:error.stage,provider_status:error.status,provider_code:error.code},502);
        return reply({error:"Twilio RCS setup failed"},502);
      }
    }
    if(input.action==="dispatch_notices"){
      const key=env("DOUG_APPROVAL_NOTICE_WORKER_SECRET");
      if(supplied.length<32||supplied.length>128)return reply({error:"Unauthorized"},401);
      if(key.length>=32&&same(supplied,key)){
        const configured=env("BUSINESS_ALERTS_INGEST_KEY");
        if(configured)return await dispatchNotice(configured);
      }
      const alertsKey=await rpc("doug_approval_notice_credentials",{p_key_hash:await sha256(supplied)});
      if(!alertsKey)return reply({error:"Unauthorized"},401);
      return await dispatchNotice(alertsKey);
    }
    if(input.action==="lifestyle_list"||input.action==="lifestyle_decide"){
      const key=request.headers.get("x-approval-lifestyle-key")??"";
      if(key.length<32||key.length>128)return reply({error:"Unauthorized"},401);
      if(input.action==="lifestyle_decide"&&
         (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.approval_id)||
           !["YES","NO"].includes(input.decision)))return reply({error:"Invalid approval decision"},400);
      const args=input.action==="lifestyle_list"?{}:{p_id:input.approval_id,p_decision:input.decision};
      const result=await rpc("doug_approval_lifestyle",{p_key_hash:await sha256(key),...args});
      return input.action==="lifestyle_list"?reply({approvals:result}):reply({approval:result},result?200:404);
    }
    const worker=request.headers.get("x-approval-worker")??"";
    if(!/^[a-z][a-z0-9_-]{1,31}$/.test(worker))return reply({error:"Unauthorized"},401);
    const configured=JSON.parse(env("DOUG_APPROVAL_WORKER_KEYS")||"{}");
    const key=Object.hasOwn(configured,worker)?configured[worker]:undefined;
    if(typeof key!=="string"||key.length<32||!same(supplied,key))return reply({error:"Unauthorized"},401);

    switch(input.action){
      case "request": return reply({approval:await rpc("doug_approval_create",{p_worker:worker,
        p_task_key:input.task_key,p_action:input.business_action,p_summary:input.summary,
        p_urgency:input.urgency??"routine"})});
      case "status": return reply({approval:await rpc("doug_approval_worker_status",{p_worker:worker,p_task_key:input.task_key})});
      case "claim": return reply({continuation:await rpc("doug_approval_worker_claim",{p_worker:worker})});
      case "finish": return reply({recorded:await rpc("doug_approval_worker_finish",{p_worker:worker,
        p_id:input.approval_id,p_lease:input.lease_id,p_outcome:input.outcome})});
      default:return reply({error:"Unknown action"},400);
    }
  }catch(error){
    if(error instanceof Error&&error.message.endsWith(":42501"))return reply({error:"Unauthorized"},401);
    return reply({error:"Approval request could not be processed"},503);
  }
});
