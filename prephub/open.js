"use strict";
const statusNode=document.querySelector("#status");
const token=location.hash.slice(1);
const backend="https://fklchtsxahepzfzgcqdp.supabase.co";
const params=new URLSearchParams(location.search);
const trackingRef=params.get("ref");
const emailTouch=params.get("touch");
const view=params.get("view");
const creditAction=params.get("credit_action");
const taxHelp=params.get("tax_help")==="1";
const creditPanel=params.get("credit_panel");
const key="sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk";

async function openEntry(){
 // Kept for this visit, so the request still goes through if they have to sign in by hand.
 if(taxHelp)try{sessionStorage.setItem("dpa-tax-help","1");}catch{/* The address carries it too. */}
 history.replaceState(history.state,"",location.pathname);
 const client=window.supabase.createClient(backend,key,{auth:{storageKey:"dpa-prephub-auth-v2"}});
 const {leadId,destination}=await window.dpaPersonalEntry.redeem(client,token);
 if(destination==="prephub"){
  try{sessionStorage.setItem("dpa-measurement-new-login","1");}
  catch{window.DpaGoogleTracking?.event("prephub_login");}
 }
 window.dpaPersonalEntry.trackEmailTouch(emailTouch);
 const next=new URL(destination==="application"?"/application/":"/prephub/",location.origin);
 next.searchParams.set("lead",leadId);
 if(destination==="application"&&trackingRef)next.searchParams.set("ref",trackingRef);
 if(destination!=="application"&&["overview","credit","income","employment","taxes","documents","savings","money"].includes(view))
  next.searchParams.set("view",view);
 if(destination==="prephub" && view==="credit" && /^[a-z0-9-]{1,30}$/.test(creditAction||""))
  next.searchParams.set("credit_action",creditAction);
 if(destination==="prephub"&&view==="credit"&&["reports","flags","disputes","followup","plans"].includes(creditPanel))
  next.searchParams.set("credit_panel",creditPanel);
 if(destination==="prephub"&&view==="taxes"&&taxHelp)next.searchParams.set("tax_help","1");
 location.replace(next.href);
}

const begin=()=>openEntry().catch(error=>{
 // They have a password now, or the link is old. Same place, one step: sign in with their email filled in. Still signed in? Straight in.
 if(error.signin?.email){
  try{localStorage.setItem("dpa_prephub_email",error.signin.email);localStorage.setItem("dpa_prephub_require_email","1");if(!error.signin.password)sessionStorage.setItem("dpa_prephub_oldlink","1");}catch{/* They can type it. */}
  const next=new URL("/prephub/",location.origin);if(["overview","credit","income","employment","taxes","documents","savings","money"].includes(view))next.searchParams.set("view",view);
  return location.replace(next.href);
 }
 statusNode.textContent=error.message;
 document.querySelector("#fallback").hidden=false;
});
if(document.visibilityState==="visible")begin();
else document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")begin();},{once:true});
