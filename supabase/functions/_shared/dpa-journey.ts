import {dpaStateOffer,resolveDpaOfferState} from "../../../manager/dpa-state-offer.mjs";
import {DPA_READINESS_REEL_URL,renderDpaReadinessEmail,dpaReadinessSmsSegments} from "../../../manager/dpa-readiness-templates.mjs";
import {prephubEntry} from "./prephub-entry.ts";

export const stages:Record<string,string>={
 ready:"ready",workshop_watched:"watched",workshop_unwatched_24h:"unwatched",
 application_open_2d:"day2",application_open_5d:"day5",application_submitted:"submitted"
};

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

async function application(db:any,lead:string){
 const url=new URL(await prephubEntry(db,lead,"application"));
 const ref=verified(await db.rpc("prephub_issue_application_ref",{p_lead:lead}));
 if(ref)url.searchParams.set("ref",String(ref));
 return url.href;
}

async function actions(db:any,job:any){
 const stage=stages[job.step];
 if(!stage)throw Error("Unknown DPA readiness milestone");
 const result:{action:string,url:string}[]=[];
 if(["ready","unwatched","day2","day5"].includes(stage))result.push({action:"workshop",url:await workshop(db,job.lead_id,job.workshop_id)});
 if(["ready","watched","day2","day5"].includes(stage))result.push({action:"application",url:await application(db,job.lead_id)});
 if(["unwatched","day5"].includes(stage))result.push({action:"reel",url:DPA_READINESS_REEL_URL});
 return result;
}

async function compact(db:any,lead:string,links:{action:string,url:string}[]){
 const token=verified(await db.rpc("prephub_mint_journey_link",{p_lead:lead,p_actions:links}));
 if(typeof token!=="string"||!/^[A-Za-z0-9_-]{22}$/.test(token))throw Error("DPA journey link unavailable");
 return "https://dpahelpcenter.com/j/#"+token;
}

async function offerState(db:any,job:any){
 const current=verified(await db.from("prephub_leads").select("assessment,zip,phone,nurture_state").eq("id",job.lead_id).single());
 return resolveDpaOfferState(current);
}

export async function makeJourneyEmail(db:any,job:any,settings:{business:string,address:string,unsubscribeUrl:string},tracking:any){
 const links=await actions(db,job);
 const get=(key:string)=>links.find(link=>link.action===key)?.url;
 const app=get("application");
 const reel=get("reel");
 const trackedReel=reel?await compact(db,job.lead_id,[{action:"reel",url:reel}]):undefined;
 return renderDpaReadinessEmail(stages[job.step],{
  ...settings,state:await offerState(db,job),firstName:job.first_name,workshopUrl:get("workshop"),
  applicationUrl:app&&tracking?tracking.link(app):app,reelUrl:trackedReel
 });
}

export async function makeJourneySms(db:any,job:any){
 const stage=stages[job.step];
 const links=await actions(db,job);
 const link=links.length?await compact(db,job.lead_id,links):"";
 const offer=dpaStateOffer(await offerState(db,job));
 const offerLine=offer.headline+(offer.qualifier?". "+offer.qualifier:"");
 const copy:Record<string,string>={
   ready:"Congratulations! 100% readiness. Credit, Income, Employment, Taxes. "+offerLine,
   watched:"You watched it. Start your application.",
   unwatched:offerLine+" Reel 03: Comment STARTED.",
   day2:"⏰ 2 days: Resume your application.",
   day5:"⏰ Day 5: Resume or comment STARTED.",
   submitted:"🏡 Application received. Doug will reach out about next steps."
 };
 const body="DPA Help Center: "+copy[stage]+(link?" "+link:"")+" Reply STOP to opt out.";
 if(dpaReadinessSmsSegments(body).segments>2)throw Error("DPA journey SMS is over two segments");
 return body;
}

