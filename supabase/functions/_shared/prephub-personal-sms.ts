import { renderLeadTextDraft } from "../../../manager/prephub-sms-redesign.mjs";

export function personalLeadSmsEnabled() {
  return globalThis.Deno?.env.get("PREPHUB_PERSONAL_SMS_APPROVED") === "true";
}

export async function makePersonalLeadSms(db:any,leadId:string,linksForScore:(score:number)=>Promise<{videoUrl:string,nextUrl:string}>) {
  const {data:lead,error}=await db.from("prephub_autopilot_snapshot")
    .select("first_name,current_readiness_score,next_section,assessment")
    .eq("id",leadId).single();
  if(error||!lead)throw Error("PREPHUB personal message lead unavailable");
  const links=await linksForScore(lead.current_readiness_score);
  return renderLeadTextDraft({
    firstName:lead.first_name,selectedState:lead.assessment?.state,score:lead.current_readiness_score,
    section:lead.next_section,...links,
  });
}
