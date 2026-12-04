"use strict";
const statusNode=document.querySelector("#status");
const token=location.hash.slice(1);
const backend="https://fklchtsxahepzfzgcqdp.supabase.co";
const params=new URLSearchParams(location.search);
const trackingRef=params.get("ref");
const emailTouch=params.get("touch");
const view=params.get("view");
const key="sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk";

async function openEntry(){
 history.replaceState(history.state,"",location.pathname);
 if(!token)throw Error("Open the personal sign-in link from your message.");
 const response=await fetch(backend+"/functions/v1/prephub-entry",{method:"POST",
  headers:{"Content-Type":"application/json"},body:JSON.stringify({token})});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||"Could not open PREPHUB.");
 const client=window.supabase.createClient(backend,key,{auth:{storageKey:"dpa-prephub-auth-v2"}});
 const {data:session,error}=await client.auth.verifyOtp({token_hash:data.otp,type:"magiclink"});
 if(error||!session.session)throw Error("Could not open your account. Request a fresh link.");
 const claimed=await client.rpc("claim_prephub_lead",{p_lead_id:data.lead_id});
 if(claimed.error)throw Error("Your account was authenticated, but the PREPHUB record could not be opened.");
 try{
  localStorage.removeItem("dpa_prephub_require_email");
  localStorage.removeItem("dpa_prephub_next_view");
  if(session.user?.email)localStorage.setItem("dpa_prephub_email",session.user.email);
  localStorage.setItem("dpa_prephub_lead_id",data.lead_id);
 }catch{}
 if(/^[0-9a-f-]{36}$/i.test(emailTouch||""))
  void fetch(backend+"/functions/v1/prephub-email-activity?id="+encodeURIComponent(emailTouch),{method:"POST",keepalive:true}).catch(()=>{});
 const next=new URL(data.destination==="application"?"/application/":"/prephub/",location.origin);
 next.searchParams.set("lead",data.lead_id);
 if(data.destination==="application"&&trackingRef)next.searchParams.set("ref",trackingRef);
 if(data.destination!=="application"&&["overview","credit","income","employment","taxes","documents","savings"].includes(view))
  next.searchParams.set("view",view);
 location.replace(next.href);
}

const begin=()=>openEntry().catch(error=>{
 statusNode.textContent=error.message;
 document.querySelector("#fallback").hidden=false;
});
if(document.visibilityState==="visible")begin();
else document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")begin();},{once:true});
