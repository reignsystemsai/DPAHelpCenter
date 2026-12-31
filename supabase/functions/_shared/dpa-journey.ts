import { instagramHandoff, instagramMessage, instagramEmail } from "./prephub-instagram-handoff.ts";
import { approvedSmsFormat } from "../../../manager/prephub-sms-plan.mjs";
import {resolveDpaOfferState} from "../../../manager/dpa-state-offer.mjs";
import {bookingLink} from "./booking-link.ts";
import {letterWords,renderDpaReadinessEmail,renderCompactDpaReadinessSms,dpaReadinessSmsSegments} from "../../../manager/dpa-readiness-templates.mjs";
import {creditContent,creditEmail,creditHandoff,creditTemplate} from "./prephub-credit-delivery.mjs";
import {prephubEntry} from "./prephub-entry.ts";
import {savingsShort,savingsPage,priceHigh} from "./savings-short.ts";

export const stages:Record<string,string>={
 ready:"ready",workshop_watched:"watched",workshop_unwatched_24h:"unwatched",
 application_start_4d:"start4",application_start_10d:"start10",application_start_21d:"start21",
 application_open_2d:"day2",application_open_5d:"day5",application_open_10d:"day10",application_open_21d:"day21",
 application_submitted:"submitted"
};
// Monthly check-ins carry their month (check_in_2027_01), so each month goes out once.
export const stageFor=(step:string)=>/^check_in_\d{4}_\d{2}$/.test(step)?"month":stages[step];

function verified<T>(result:{data:T,error:any}) {
 if(result.error)throw Error("DPA journey link could not be prepared");
 return result.data;
}

async function workshop(db:any,lead:string,webinar:string){
 if(!webinar)throw Error("DPA workshop is not configured");
 const token=verified(await db.rpc("prephub_autopilot_webinar_link",{p_webinar:webinar,p_lead:lead}));
 if(!token)throw Error("DPA workshop link unavailable");
 const destination="https://www.dpahelpcenter.com/webinar/"+encodeURIComponent(webinar)+"#room="+encodeURIComponent(token);
 const row=verified(await db.from("prephub_autopilot_video_links").upsert({lead_id:lead,slot:"dpa_webinar",destination},
   {onConflict:"lead_id,slot"}).select("id").single()) as {id:string};
 return "https://www.dpahelpcenter.com/prephub/video.html#"+row.id;
}

export async function application(db:any,lead:string){
 const url=new URL(await prephubEntry(db,lead,"application"));
 const ref=verified(await db.rpc("prephub_issue_application_ref",{p_lead:lead}));
 if(ref)url.searchParams.set("ref",String(ref));
 return url.href;
}

// Short booking link for texts. A 100% ready person always lands on Doug's own calendar.
export async function shortBook(db:any,lead:string,state:string|null){
 const full=await bookingLink(lead),token=new URL(full).searchParams.get("t")||"";
 const code=verified(await db.rpc("dpa_book_short_issue",{p_lead:lead,p_token:token}));
 if(typeof code!=="string"||!/^[A-HJ-NP-Z2-9]{6}$/.test(code))throw Error("DPA booking link unavailable");
 return "dpahelpcenter.com/book?"+code;
}

export async function compact(db:any,lead:string,links:{action:string,url:string}[]){
 const token=verified(await db.rpc("prephub_mint_journey_link",{p_lead:lead,p_actions:links}));
 if(typeof token!=="string"||!/^[A-Za-z0-9_-]{22}$/.test(token))throw Error("DPA journey link unavailable");
 return "https://dpahelpcenter.com/j/#"+token;
}

const savingsStep=(step:string)=>step==="ready"||step.startsWith("check_in_");

export async function makeJourneyEmail(db:any,job:any,settings:{business:string,address:string,unsubscribeUrl:string,state?:string},tracking:any){
 // Short on savings comes first, whatever else is true: savings is the one thing in their way.
 // Once right away, then once a month until they have it. The planner holds every other step.
 if(savingsStep(job.step)){
   const lead=verified(await db.from("prephub_leads").select("assessment").eq("id",job.lead_id).single()) as {assessment?:unknown};
   const short=savingsShort(lead.assessment);
   if(short?.hold){const save=await savingsPage(db,job.lead_id);return renderDpaReadinessEmail("nosave",{...settings,short,firstName:job.first_name,savingsUrl:tracking?tracking.link(save):save});}
 }
 if(job.step==="ready"){
   const handoff=await creditHandoff(db,job.lead_id);
   if(handoff){
     if(!handoff.pending)throw Error("Credit application already started");
     const template=await creditTemplate(db,handoff.ready_email,"email");
     const url=await application(db,job.lead_id);
     const destination=tracking?tracking.link(url):url;
     return {...creditEmail(template,{...handoff,application_url:destination},settings,destination),
       creditTemplateId:template.id};
   }
 }
 const stage=stageFor(job.step);
 if(!stage)throw Error("Unknown DPA readiness milestone");
 let near,booked="";
 if(stage==="submitted"){
   // Already picked a time: the letter says when. If that can't be read, they get the regular one.
   const {data,error}=await db.rpc("dpa_booked_call",{p_lead:job.lead_id});
   if(error)console.error("dpa-journey booked call",error.message);else booked=String(data||"");
 }
 const {buttons}=letterWords(stage),needs=(label:RegExp)=>buttons.some((b:string)=>label.test(b));
 const app=needs(/application/)?await application(db,job.lead_id):undefined;
 if(stage==="ready" && app) {
   const lead=verified(await db.from("prephub_leads").select("assessment").eq("id",job.lead_id).single()) as {assessment?:unknown};
   // A home price their income can't carry: say what fits, and no booking link.
   const high=priceHigh(lead.assessment);
   if(high)return renderDpaReadinessEmail("price",{...settings,high,firstName:job.first_name,applicationUrl:tracking?tracking.link(app):app});
   near=savingsShort(lead.assessment);
   if(instagramHandoff(lead.assessment)) return instagramEmail(job.first_name,tracking?tracking.link(app):app,settings);
 }
 return renderDpaReadinessEmail(stage,{
  ...settings,short:near,booked,firstName:job.first_name,bookUrl:await bookingLink(job.lead_id),
  workshopUrl:needs(/video/)?await workshop(db,job.lead_id,job.workshop_id):undefined,
  applicationUrl:app&&tracking?tracking.link(app):app
 });
}

export async function makeJourneySms(db:any,job:any){
 const stage=stageFor(job.step);
 if(!stage)throw Error("Unknown DPA readiness milestone");
 const lead=verified(await db.from("prephub_leads").select("assessment,zip,phone,nurture_state")
   .eq("id",job.lead_id).single()) as {assessment?:Record<string,unknown> | null,zip?:string,phone?:string,nurture_state?:string};
 if(savingsStep(job.step)&&savingsShort(lead.assessment)?.hold){
   const body=renderCompactDpaReadinessSms("nosave",{firstName:job.first_name,savingsUrl:"https://dpahelpcenter.com/prephub/?view=savings"});
   if(dpaReadinessSmsSegments(body).segments>2)throw Error("DPA journey SMS is over two segments");
   return body;
 }
 if(stage==="ready"){
   const handoff=await creditHandoff(db,job.lead_id);
   if(handoff){
     if(!handoff.pending)throw Error("Credit application already started");
     const template=await creditTemplate(db,"handoff-100-text","text");
     const link=await compact(db,job.lead_id,[{action:"application",url:await application(db,job.lead_id)}]);
     const copy=creditContent(template,{...handoff,application_url:link});
     if(!copy.actions.some(action=>action.url===link))throw Error("Credit application text is missing its secure link");
     // The emojis make it longer, and it is one of the few they get. STOP is said once, at the end.
     const body=approvedSmsFormat(copy.body.replace(/\s*Reply STOP to opt out\.?\s*$/i,"")+" "+link);
     if(dpaReadinessSmsSegments(body).segments>5)throw Error("Credit application SMS is too long");
     return body;
   }
 }
 if(stage==="ready"&&instagramHandoff(lead.assessment)){
   const link=await compact(db,job.lead_id,[{action:"application",url:await application(db,job.lead_id)}]);
   return approvedSmsFormat(instagramMessage(job.first_name)+" "+link);
 }
 const high=stage==="ready"?priceHigh(lead.assessment):null;
 if(high){
   const body=renderCompactDpaReadinessSms("price",{firstName:job.first_name,high});
   if(dpaReadinessSmsSegments(body).segments>2)throw Error("DPA journey SMS is over two segments");
   return body;
 }
 // The welcome text goes straight to the application, on a short personal link. No calendar.
 const body=renderCompactDpaReadinessSms(stage,stage==="ready"
  ?{firstName:job.first_name,applicationUrl:await compact(db,job.lead_id,[{action:"application",url:await application(db,job.lead_id)}])}
  :{firstName:job.first_name,bookUrl:await shortBook(db,job.lead_id,resolveDpaOfferState(lead))});
 // The wave and the celebration make the phone company count the welcome text in shorter parts, so it alone may be longer.
 if(dpaReadinessSmsSegments(body).segments>(stage==="ready"?5:2))throw Error("DPA journey SMS is over two segments");
 return body;
}
