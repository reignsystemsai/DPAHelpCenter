export async function withFirstContactCard(
  db:any, jobId:string, configuredService:string, form:Record<string,string>,
) {
  try {
    const config=await db.rpc("prephub_sms_config");
    const primaryService=Deno.env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim()||config.data?.service;
    if(config.error||configuredService!==primaryService)return form;
    const claim=await db.rpc("prephub_claim_first_sms_contact_card",{p_job:jobId,p_to:form.To,p_queue:"webinar"});
    if(claim.data===true&&!claim.error)return {
      ...form,From:"+16892681400",
      MediaUrl:Deno.env.get("SUPABASE_URL")+"/functions/v1/prephub-sms/dpa-help-center.vcf",
    };
  } catch {
    console.warn("PREPHUB contact card claim unavailable");
  }
  return form;
}

export async function postWithContactCardFallback(
  post:(form:Record<string,string>)=>Promise<Response>, form:Record<string,string>,
) {
  const response=await post(form);
  if(response.ok||!form.MediaUrl)return response;
  const error=await response.clone().json().catch(()=>null);
  if(error?.sid||![21620,21621,21622].includes(Number(error?.code)))return response;
  const {MediaUrl,...sms}=form;
  return post(sms);
}
