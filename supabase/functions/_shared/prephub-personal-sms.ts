import { personalSlugStem,renderLeadTextDraft } from "../../../manager/prephub-sms-redesign.mjs";

export function personalLeadSmsEnabled() {
  return globalThis.Deno?.env.get("PREPHUB_PERSONAL_SMS_APPROVED") === "true";
}

export async function makePersonalLeadSms(db:any,leadId:string) {
  const {data:lead,error}=await db.from("prephub_autopilot_snapshot")
    .select("first_name,last_name,current_readiness_score,next_section,assessment")
    .eq("id",leadId).single();
  if(error||!lead)throw Error("PREPHUB personal message lead unavailable");
  const stem=personalSlugStem(lead.first_name,lead.last_name);
  const {data:slug,error:pathError}=await db.rpc("prephub_allocate_sms_path",{p_lead:leadId,p_stem:stem});
  if(pathError||!slug)throw Error("PREPHUB personal path unavailable");
  return renderLeadTextDraft({
    firstName:lead.first_name,selectedState:lead.assessment?.state,score:lead.current_readiness_score,
    section:lead.next_section,slug,
  });
}
