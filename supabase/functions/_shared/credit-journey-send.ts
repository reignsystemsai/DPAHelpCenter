import { renderCreditJourneyEmail } from "../../../manager/credit-journey-email.mjs";
import { creditActionSpec, isLiveCreditButton } from "../../../manager/credit-journey-links.mjs";
import { mergeCreditCopy } from "../../../manager/credit-journey-model.mjs";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "./dpa-email-publisher.ts";
import { emailActivity } from "./prephub-email-activity.ts";
import { prephubEntry } from "./prephub-entry.ts";
import { application } from "./dpa-journey.ts";
import { resolveDpaOfferState } from "../../../manager/dpa-state-offer.mjs";
import { planCreditJourney } from "./credit-journey-plan.mjs";
import { bookingLink } from "./booking-link.ts";

const site = "https://www.dpahelpcenter.com";
export async function creditRpc(db:any, name:string, args:Record<string,unknown> = {}) {
  const {data,error}=await db.rpc("prephub_credit_journey_"+name,args);
  if(error)throw Error("Credit Journey "+name+" failed");
  return data;
}

export async function latestCreditJob(db:any,id:string) {
  const job=await creditRpc(db,"job",{p_id:id});
  if(!job||job.test_run)return job;
  const [facts]=await creditRpc(db,"facts",{p_lead:job.lead_id});
  return facts && planCreditJourney(facts,Date.now()).some(item=>item.id===job.template_id&&item.key===job.event_key)
    ? job : null;
}

async function template(db:any, id:string) {
  const {data,error}=await db.from("prephub_credit_journey_templates").select("*").eq("id",id).single();
  if(error || !data)throw Error("Credit Journey template unavailable");
  return data;
}

async function videoFor(db:any, job:any, slot:string) {
  if(!slot)return "";
  const {data,error}=await db.from("prephub_autopilot_videos").select("object_path").eq("slot",slot).maybeSingle();
  if(error)throw Error("Credit Journey video lookup failed");
  if(!data?.object_path)return "";
  const link=await db.from("prephub_autopilot_video_links").upsert({
    lead_id:job.lead_id,slot,object_path:data.object_path,destination:null,
  },{onConflict:"lead_id,slot"}).select("id").single();
  if(link.error||!link.data)throw Error("Credit Journey video link unavailable");
  return site+"/prephub/video.html#"+link.data.id;
}

export async function renderCreditDelivery(db:any, job:any, track:any = null) {
  const t=await template(db,job.template_id);
  const needsEntry=t.buttons.some((button:any)=>/\{\{(?:credit|plan|income)_url\}\}|\{\{credit_action:/.test(button.url));
  const needsApp=t.buttons.some((button:any)=>button.url==="{{application_url}}");
  const needsBooking=t.buttons.some((button:any)=>button.url==="{{booking_url}}");
  const choices=new Map<string,Promise<string>>();
  function entry(view:string, action?:string,panel?:string) {
    const key=[view,action,panel].join(":");
    if(!choices.has(key))choices.set(key, (async()=>{
      const url=new URL(await prephubEntry(db,job.lead_id));
      url.searchParams.set("view",view);
      if(action)url.searchParams.set("credit_action",action);
      if(panel)url.searchParams.set("credit_panel",panel);
      return track?track.link(url.href):url.href;
    })());
    return choices.get(key)!;
  }
  const qaLink=async(kind:string)=>{
    const {data,error}=await db.rpc("prephub_credit_qa_link",{p_lead:job.lead_id,p_kind:kind});
    if(error||!data)throw Error("The designated Credit Journey QA "+kind+" is unavailable");
    return data;
  };
  const booking=needsBooking?(job.test_run?await qaLink("booking"):
    await creditRpc(db,"booking",{p_lead:job.lead_id,p_test:false})):"";
  if(needsBooking&&!booking)throw Error("A submitted application and a real booking invitation are required");
  const app=needsApp?(job.test_run?await qaLink("application"):await application(db,job.lead_id)):"";
  const video = job.channel==="email" ? await videoFor(db,job,t.video_slot) : "";
  const values={
    first_name:job.first_name||"Homebuyer",readiness_score:job.test_run?(needsApp?100:75):job.readiness_score??75,
    chosen_plan:job.context?.chosen_plan||"your credit plan",check_back_date:job.context?.check_back_date||"the date you chose",
    plan_url:needsEntry?await entry("overview"):"",credit_url:needsEntry?await entry("credit"):"",
    application_url:app&&track?track.link(app):app,booking_url:booking,
    // Their own page on the credit team's calendar.
    call_url:t.buttons.some((button:any)=>button.url==="{{call_url}}")?await bookingLink(job.lead_id):"",
  };
  const state=t.state_variant||resolveDpaOfferState({assessment:job.assessment,zip:job.zip,nurture_state:job.state});
  const fill=(value:string)=>mergeCreditCopy(value,values,state);
  const result=await Promise.all(t.buttons.map(async (button:any)=>{
    const spec=creditActionSpec(button);
    const url=spec.kind==="entry"?await entry(spec.view,undefined,spec.panel):
      spec.view?await entry(spec.view,spec.kind):fill(button.url);
    if(!isLiveCreditButton(url))throw Error("Credit Journey button requires a live DPA Help Center destination");
    const label=button.label;
    if(t.video_slot&&/^(Watch now|Watch \+ continue)$/.test(label)&&!video)
      return [{kind:spec.kind,label:"Continue in PREPHUB",url}];
    if(t.video_slot&&/^(Watch now|Watch \+ continue)$/.test(label))return [];
    return [{kind:spec.kind,label:fill(label),url}];
  }));
  const actions=result.flat();
  if(video)actions.unshift({kind:"video",label:"Watch the video",url:video});
  const fallback=t.video_slot&&!video;
  return {t,actions,state,firstName:values.first_name,readiness:values.readiness_score,subject:fill(fallback?t.no_video_subject:t.subject),
    preview:fill(fallback?t.no_video_preview:t.preview),body:fill(fallback?t.no_video_body:t.body),video};
}

export async function sendCreditEmail(db:any, job:any) {
  const key=Deno.env.get("RESEND_API_KEY");
  if(!key)throw Error("Credit Journey email provider unavailable");
  const email=job.email.trim().toLowerCase();
  if(job.test_run&&email!=="drtglobal+prep1213@gmail.com")throw Error("Credit Journey test recipient changed");
  const publisher=await dpaEmailPublisher(db,email);
  const tracking=job.test_run?null:await emailActivity(db,job.lead_id);
  const copy=await renderCreditDelivery(db,job,tracking);
  const message=renderCreditJourneyEmail(copy,publisher);
  const fresh=await latestCreditJob(db,job.id);
  if(!fresh||fresh.email.trim().toLowerCase()!==email)return null;
  if(!job.test_run && copy.t.counted) {
    const gate=await db.rpc("prephub_engagement_reserve_touch",{p_lead:job.lead_id,p_channel:"email",p_action:job.id});
    if(gate.error)throw Error("Credit Journey cadence check failed");
    if(!gate.data)return {defer:true};
  }
  const response=await fetch("https://api.resend.com/emails",{
    method:"POST",signal:AbortSignal.timeout(10000),
    headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"credit-journey/"+job.id},
    body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
      reply_to:"info@dpahelpcenter.com",to:[email],subject:message.subject,html:tracking?tracking.html(message.html):message.html,text:message.text,
      headers:dpaUnsubscribeHeaders(publisher.unsubscribeUrl)}),
  });
  if(response.status===429)return {defer:true};
  const result=await response.json();
  if(!response.ok||!result.id)throw Error("Credit Journey email acceptance could not be confirmed ("+response.status+")");
  await creditRpc(db,"finish",{p_id:job.id,p_status:"accepted",p_receipt:result.id});
  await tracking?.bind(result.id);
  if(!job.test_run)await db.from("lead_communications").upsert({id:job.id,lead_id:job.lead_id,channel:"email",
    direction:"outbound",provider:"resend",status:"sent",template_key:"prephub_credit_"+job.template_id,
    subject:copy.subject,provider_message_id:result.id},{onConflict:"id",ignoreDuplicates:true});
  return result.id;
}

export async function creditTextCopy(db:any, job:any, suppliedLink?: string) {
  const {body,actions}=await renderCreditDelivery(db,job);
  const [action]=actions;
  if (!action) return body;
  if (actions.length !== 1) throw Error("Credit SMS requires one preview link");
  // Every link is theirs alone: one tap opens their booking page, or signs them in on the right step.
  let data=suppliedLink||action.url;
  if (!suppliedLink && action.kind==="call") {
    const issued=await db.rpc("dpa_book_short_issue",{p_lead:job.lead_id,p_token:new URL(action.url).searchParams.get("t")||""});
    if (!issued.error && /^[A-HJ-NP-Z2-9]{6}$/.test(String(issued.data))) data="dpahelpcenter.com/call?"+issued.data;
  }
  const footer="Questions? Just reply. We answer fast. Reply STOP to opt out.";
  const hasFooter=body.endsWith(footer);
  const copy=hasFooter ? body.slice(0,-footer.length).trimEnd() : body;
  return [copy,data,...(hasFooter ? [footer] : [])].join("\n\n");
}

export async function creditCallCopy(db:any, job:any) {
  const t=await template(db,job.template_id);
  const values={first_name:job.first_name||"Homebuyer",...job.context};
  const fill=(wording:string)=>mergeCreditCopy(wording,values,job.state);
  return {id:t.id,version:t.revision,
    content:{opening:fill(t.body),objective:fill(t.label),
      key_points:t.branches.map(fill),voicemail:t.branches.find((line:string)=>/^Voicemail/i.test(line))||"",
      transfer_policy:"Record the lead's answer. Never describe a plan as purchased or promise a credit result."}};
}
