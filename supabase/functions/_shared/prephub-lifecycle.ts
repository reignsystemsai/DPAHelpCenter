import { COMPANY_LEGAL, COMPANY_LICENSE } from "../../../manager/specialist-signature.mjs";
import { spaceText } from "../../../manager/text-spacing.mjs";
import { resendWebhookSecret, signedOptOut } from "./webinar-email.ts";

const site = "https://www.dpahelpcenter.com";
const webinarPage = site + "/webinar/";
const prepHubPage = site + "/prephub/";
const escape = (value: string) => String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]!));
const read = (result: any) => { if (result.error) throw new Error("Outreach database operation failed"); return result.data; };
export const consentVersion = "2026-11-30";
export const emailConsent = "I agree to receive DPA Help Center emails about homebuyer preparation, webinars, and PrepHub. Consent is optional. I can unsubscribe at any time.";
export const phoneConsent = "I agree that DPA Help Center may use Daisy, an AI voice, or other automated technology to call and text the number I provide about homebuyer preparation, PrepHub, and webinars. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is optional and is not a condition of buying or receiving services.";
const normalEmail = (value: string) => value.trim().toLowerCase();
export const phoneNumber = (value: unknown) => {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length === 10 ? "+1" + digits : /^[1-9]\d{10,14}$/.test(digits) ? "+" + digits : "";
};
function hasSeparateSmsConsent(lead: any) {
  const consent = lead.assessment?.sms_consent;
  return consent?.opted_in === true && ["2026-12-01 optional_web_checkbox", "2026-12-30 contact_button"].includes(`${consent.disclosure_version} ${consent.capture_method}`) && Number.isFinite(Date.parse(consent.received_at)) &&
    Boolean(phoneNumber(lead.phone)) && phoneNumber(consent.phone) === phoneNumber(lead.phone);
}
function validUrl(link: unknown) {
  try { const url = new URL(String(link)); return url.protocol === "https:" && !url.username && !url.password ? url.href : ""; } catch { return ""; }
}
export async function blockedEmail(db: any, email: string) {
  return Boolean(read(await db.from("prephub_email_suppressions").select("email").eq("email",normalEmail(email)).maybeSingle()));
}
export async function allowedPhone(db: any, phone: string, channel: "call" | "sms") {
  return Boolean(read(await db.rpc("prephub_outreach_access",{p_phone:phone,p_channel:channel})));
}
export async function marketingDetails(db: any,email: string,key: string) {
  if (await blockedEmail(db,email)) throw new Error("Recipient is unsubscribed or suppressed");
  const publisher = read(await db.from("prephub_publisher_settings").select("*").eq("id",true).single());
  if (!publisher.mailing_address?.trim() || !publisher.nmls?.trim() || !await resendWebhookSecret(db)) throw new Error("Marketing email delivery is not configured");
  const unsubscribe = new URL("/functions/v1/webinar-public",Deno.env.get("SUPABASE_URL"));
  unsubscribe.search = new URLSearchParams({action:"unsubscribe",email:normalEmail(email),sig:await signedOptOut(normalEmail(email),key)}).toString();
  const links = (publisher.social_links || []).map((link: any) => ({label:String(link.label || ""),url:validUrl(link.url)})).filter((link: any) => link.label && link.url);
  const footer = `<hr><p>${links.map((link: any) => `<a href="${escape(link.url)}">${escape(link.label)}</a>`).join(" · ")}</p><p>${COMPANY_LEGAL} · ${COMPANY_LICENSE}<br>${escape(publisher.mailing_address)}</p><p><a href="${escape(unsubscribe.href)}">Unsubscribe</a> · <a href="${site}/privacy/">Privacy</a> · <a href="${site}/sms-terms/">SMS terms</a></p>`;
  return {footer,unsubscribe:unsubscribe.href,from:Deno.env.get("RESEND_FROM_EMAIL") || "DPA Help Center PrepHub <ready@mail.dpahelpcenter.com>"};
}
const copy: Record<string,[string,string]> = {
  welcome:["Welcome to PrepHub","PrepHub helps you organize the steps toward buying your first home. Start with the webinar or sign in to work through your preparation at your own pace."],
  invite_1:["Pick a time for the homebuyer webinar","The webinar walks you through credit, budgeting, income records, and the cash you may need to close. Choose a session that works for you."],
  invite_2:["What’s your first homebuying step?","Bring one question about buying a home to the webinar. We cover how to pick a realistic next step and where to save it in PrepHub."],
  invite_3:["The first-time buyer webinar is available","If you’re still deciding where to begin, pick an hourly webinar session or sign in to PrepHub and choose one preparation task."],
  missed_call:["The PrepHub links we called about","Daisy called to help you get started. Here are the webinar and PrepHub links so you can continue whenever you’re ready."],
  foundation:["Your Preparation Foundation plan","Start with one area in PrepHub: credit, monthly budget, employment, or documents. Write down what you’ll do this week."],
  foundation_next:["Check off one preparation task","Reopen your PrepHub plan. Record what you completed and identify the next task you can finish."],
  almost_ready:["Your Almost Lender-Ready checklist","Review the remaining preparation area in PrepHub and list the documents or questions you want to bring to a lender."],
  almost_ready_next:["Organize your remaining documents","Return to your checklist. Keep records private and ask your lender which items they need and how to submit them securely."],
  ready:["Your Ready Buyer checklist","You’ve reached the top PrepHub readiness tier. Review your budget and document checklist before speaking with a lender. PrepHub’s score is educational. A lender independently determines eligibility."],
  ready_next:["Questions for your lender","Write down questions about the full monthly payment, estimated cash to close, and any assistance requirements. Review them with a lender before committing."],
};
function track(score: number) { return score >= 100 ? "ready" : score >= 75 ? "almost_ready" : "foundation"; }
function emailPermission(lead: any) {
  const c = lead.assessment?.marketing_email_consent;
  return c?.opted_in === true && c?.version === consentVersion && c?.email === normalEmail(lead.email) && c?.wording === emailConsent && Number.isFinite(Date.parse(c?.recorded_at));
}
export async function sendLifecycle(db: any,key: string) {
  if (!Deno.env.get("RESEND_API_KEY") || !await resendWebhookSecret(db)) return;
  const publisher = read(await db.from("prephub_publisher_settings").select("mailing_address,nmls").eq("id",true).single());
  if (!publisher.mailing_address || !publisher.nmls) return;
  const activeWebinar = read(await db.from("webinars").select("id").eq("status","active").eq("registration_path","/webinar").maybeSingle());
  if (!activeWebinar) return;
  const jobs = read(await db.rpc("claim_prephub_outreach"));
  await Promise.all(jobs.map(async (job: any) => {
    const finish = async (fields: Record<string,unknown>) => read(await db.from("prephub_outreach_jobs").update({lease_until:null,...fields}).eq("id",job.id).eq("attempts",job.attempts));
    const sms = job.kind === "missed_call_sms";
    try {
      const lead = read(await db.from("prephub_leads").select("id,first_name,phone,email,claimed_at,current_readiness_score,assessment").eq("id",job.lead_id).single());
      const ops = read(await db.from("lead_operations").select("archived_at,deleted_at").eq("lead_id",job.lead_id).maybeSingle());
      const prefs = read(await db.from("prephub_contact_preferences").select("email_paused,call_paused").eq("lead_id",job.lead_id).maybeSingle());
      const invite = job.kind.startsWith("invite_");
      const onboarding = /^(foundation|almost_ready|ready)(?:_next)?$/.test(job.kind);
      const rsvp = invite ? read(await db.from("webinar_registrations").select("id").eq("lead_id",lead.id).limit(1).maybeSingle()) : null;
      if (ops?.archived_at || ops?.deleted_at || (invite && (lead.claimed_at || rsvp)) ||
          (onboarding && (!lead.claimed_at || job.kind.replace(/_next$/,"") !== track(lead.current_readiness_score))) ||
          (sms ? prefs?.call_paused || !hasSeparateSmsConsent(lead) || !await allowedPhone(db,lead.phone,"sms") :
            prefs?.email_paused || !emailPermission(lead) || await blockedEmail(db,lead.email))) {
        await finish({status:"canceled"}); return;
      }
      const previous = read(await db.from("lead_communications").select("provider_message_id").contains("metadata",{outreach_job:job.id}).limit(1).maybeSingle());
      if (previous?.provider_message_id) { await finish({status:"sent",provider_id:previous.provider_message_id}); return; }
      let providerId, subject: string;
      if (sms) {
        const account = Deno.env.get("TWILIO_ACCOUNT_SID"), token = Deno.env.get("TWILIO_AUTH_TOKEN");
        const service = Deno.env.get("PREPHUB_TWILIO_MESSAGING_SERVICE_SID");
        // Require the registered Messaging Service and its inbound STOP connection.
        if (!account || !token || !service || Deno.env.get("PREPHUB_TWILIO_STOP_CONFIGURED") !== "true") {
          await finish({status:"pending",due_at:new Date(Date.now()+86400000).toISOString()}); return;
        }
        subject = "Missed call: PrepHub links";
        const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,{
          method:"POST",signal:AbortSignal.timeout(12000),headers:{Authorization:"Basic "+btoa(account+":"+token)},
          body:new URLSearchParams({To:phoneNumber(lead.phone),MessagingServiceSid:service,
            Body:spaceText(`DPA Help Center: Daisy called about your PREPHUB preparation. Webinar: ${webinarPage} PREPHUB: ${prepHubPage} Reply STOP to opt out.`)})
        });
        const result = await response.json();
        if (result.code === 21610) { read(await db.rpc("prephub_stop_phone",{p_phone:lead.phone,p_source:"twilio_21610"})); await finish({status:"canceled"}); return; }
        if (!response.ok || !result.sid) throw Error("Text not confirmed");
        providerId=result.sid;
      } else {
        const [name,message] = copy[job.kind];
        subject=name;
        const details = await marketingDetails(db,lead.email,key);
        const response = await fetch("https://api.resend.com/emails",{
          method:"POST",signal:AbortSignal.timeout(12000),headers:{Authorization:"Bearer "+Deno.env.get("RESEND_API_KEY"),
            "Content-Type":"application/json","Idempotency-Key":"prephub-outreach-"+job.id},
          body:JSON.stringify({from:details.from,to:[lead.email],reply_to:"info@dpahelpcenter.com",subject,
            html:`<p>Hi ${escape(lead.first_name || "Homebuyer")},</p><p>${escape(message)}</p><p><a href="${webinarPage}">Register for the webinar</a> · <a href="${prepHubPage}">Log in to PrepHub</a></p>${details.footer}`,
            headers:{"List-Unsubscribe":"<"+details.unsubscribe+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}})
        });
        const result=await response.json();
        if (!response.ok || !result.id) throw Error("Email not confirmed");
        providerId=result.id;
      }
      read(await db.from("lead_communications").insert({lead_id:lead.id,channel:sms?"sms":"email",direction:"outbound",
        provider:sms?"twilio":"resend",template_key:"prephub_"+job.kind,subject,status:"sent",
        provider_message_id:providerId,metadata:{outreach_job:job.id}}));
      await finish({status:"sent",provider_id:providerId});
    } catch {
      // Twilio cannot guarantee idempotency if acceptance is unconfirmed.
      await finish(!sms && job.attempts<4 ? {status:"pending",due_at:new Date(Date.now()+120000).toISOString()} : {status:"failed"});
    }
  }));
}
