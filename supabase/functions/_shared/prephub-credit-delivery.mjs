import { mergeCreditCopy } from "../../../manager/credit-journey-model.mjs";
import { dpaEmailParagraphs, renderDpaEmail } from "../../../manager/dpa-email-brand.mjs";

export const creditFollowUp = "handoff-100-email-2";
export const creditBooking = "handoff-application-submitted-email";

export async function creditTemplate(db, id, channel) {
  const {data,error} = await db.from("prephub_credit_journey_templates")
    .select("id,channel,subject,preview,body,buttons,revision").eq("id",id).eq("channel",channel).single();
  if (error || !data) throw Error("Credit Journey template unavailable");
  return data;
}

export async function creditHandoff(db, leadId) {
  const {data,error} = await db.rpc("prephub_credit_handoff",{p_lead:leadId});
  if (error) throw Error("Credit Journey stage unavailable");
  return data;
}

export function creditContent(template, fields) {
  const fill = value => mergeCreditCopy(value, fields, fields.state);
  return {
    subject:fill(template.subject), preheader:fill(template.preview), body:fill(template.body),
    actions:template.buttons.map(({label,url})=>({label:fill(label),url:fill(url)})),
  };
}

export function creditEmail(template, fields, publisher, requiredUrl) {
  const copy=creditContent(template, fields);
  // Application and booking messages each need their own recipient-specific destination.
  if(!copy.subject || !copy.body || !copy.actions.some(action=>action.url===requiredUrl))
    throw Error("The Credit Journey template needs its secure action link");
  return {
    subject:copy.subject,
    text:[copy.body,...copy.actions.map(({label,url})=>label+": "+url)].join("\n\n"),
    html:renderDpaEmail({...publisher,title:copy.subject,preheader:copy.preheader,
      bodyHtml:dpaEmailParagraphs(copy.body),actions:copy.actions}),
  };
}
