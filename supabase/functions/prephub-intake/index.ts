import { addComeBack } from "../../../manager/dpa-come-back.mjs";
import { instagramEmail, instagramHandoff } from "../_shared/prephub-instagram-handoff.ts";
import {resolveDpaOfferState} from "../../../manager/dpa-state-offer.mjs";
import {renderWelcomeV2} from "../../../manager/dpa-welcome-v2.mjs";
import {planSubject} from "../../../manager/next-step.mjs";
import {preparationEmailHtml,preparationEmailText} from "../../../manager/prephub-plan-email.mjs";
import {renderDpaAccessEmail,renderDpaEmail,escapeDpaEmail} from "../../../manager/dpa-email-brand.mjs";
import {dpaEmailPublisher,dpaUnsubscribeHeaders} from "../_shared/dpa-email-publisher.ts";
import {renderDpaReadinessEmail} from "../../../manager/dpa-readiness-templates.mjs";
import {prephubEntry} from "../_shared/prephub-entry.ts";
import {savingsShort,savingsPage,loanMatch,priceHigh} from "../_shared/savings-short.ts";
import {application} from "../_shared/dpa-journey.ts";
import {emailActivity} from "../_shared/prephub-email-activity.ts";
import {enqueueIntakeCall,runIntakeCalls} from '../_shared/automatic-intake-calls.ts';
import {intakeConsent,intakePhone} from '../_shared/intake-call-policy.ts';
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { normalizeSmsConsent } from "../_shared/sms-consent.ts";
import { nurtureLeadContext, renderNurtureEmail } from "../../../manager/nurture-templates.mjs";
import { signedOptOut } from "../_shared/webinar-email.ts";

function cors(_origin: string | null) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, PUT, OPTIONS",
  };
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json" },
  });
}

function clean(value: unknown, max = 250) {
  return String(value ?? "").trim().slice(0, max);
}

function intakeAttribution(payload: Record<string, unknown>) {
  const fields = Object.fromEntries(["utm_source", "utm_campaign", "utm_medium", "utm_content", "utm_term",
    "gclid", "gbraid", "wbraid", "fbclid", "landing_path"].map(key =>
      [key, clean(payload[key], key === "fbclid" ? 512 : key.endsWith("clid") || key.endsWith("braid") ? 256 : 160)]));
  let referrer = "";
  try {
    const url = new URL(clean(payload.referrer, 255));
    if (["https:", "http:"].includes(url.protocol)) referrer = url.origin;
  } catch { if (payload.referrer === "direct") referrer = "direct"; }
  return { ...fields, referrer };
}

// The site sends "fthomebuyers.com" and the iPhone app sends "FT Homebuyers iPhone app".
function fromFtHomebuyers(payload: Record<string, unknown>) {
  return /^(fthomebuyers\.com|FT Homebuyers iPhone app)$/.test(clean(payload.site, 60));
}

function bool(value: unknown): boolean | null {
  if (value === true || value === "Yes") return true;
  if (value === false || value === "No") return false;
  return null;
}

const taskCatalog = {
  credit: {
    title: "Credit Readiness",
    description: "Build toward the 640+ credit range used by many DPA programs.",
    action_url: "https://www.dpahelpcenter.com/credit/",
    position: 1,
  },
  dti: {
    title: "Income / DTI Review",
    description: "Review your buying power, income, and debt-to-income position.",
    action_url: "https://www.dpahelpcenter.com/dti",
    position: 2,
  },
  job: {
    title: "Employment Readiness",
    description: "Document a stable work, school, military, or qualifying income history.",
    action_url: "https://www.dpahelpcenter.com/employment/",
    position: 3,
  },
  taxes: {
    title: "Tax Document Readiness",
    description: "Prepare the tax records needed to verify qualifying income.",
    action_url: "https://www.dpahelpcenter.com/taxes/",
    position: 4,
  },
} as const;

async function sendPrepHubEmail(
  client:any,
  email: string,
  firstName: string,
  score: number,
  focusAreas: Array<keyof typeof taskCatalog>,
  loginUrl: string,
  idempotencyKey?: string,
  dpaWelcome?: {subject:string;html:string;text?:string},
  tracking?: Awaited<ReturnType<typeof emailActivity>>,
  state?:string|null,
  dpa = Boolean(dpaWelcome),
) {
  const apiKey = clean(Deno.env.get("RESEND_API_KEY"), 500);
  if (!apiKey) {
    console.error("Readiness email skipped: RESEND_API_KEY is missing.");
    return { ok: false, status: "not_configured" };
  }

  try {
    const {data: suppressed,error: suppressionError} = await client.from("prephub_email_suppressions")
      .select("email").eq("email",email.trim().toLowerCase()).maybeSingle();
    if (suppressionError) throw suppressionError;
    if (suppressed) return {ok:false,status:"suppressed"};
    const publisher = await dpaEmailPublisher(client,email);
    const html = dpaWelcome?.html || preparationEmailHtml(firstName,score,focusAreas,loginUrl,{...publisher,state});
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(12000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: dpaWelcome ? "DPA Help Center <ready@mail.dpahelpcenter.com>" : "DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>",
        to: [email],
        reply_to: "info@dpahelpcenter.com",
        subject: dpaWelcome ? dpaWelcome.subject : planSubject(firstName,score),
        html: tracking?.html(html) || html,
        headers:dpaUnsubscribeHeaders(publisher.unsubscribeUrl),
        ...(dpaWelcome?.text ? {text:dpaWelcome.text} : !dpaWelcome ? {text:preparationEmailText(firstName,score,focusAreas,loginUrl,state) +
          "\n\n" + publisher.address + "\nUnsubscribe: " + publisher.unsubscribeUrl} : {}),
        tags: [{
          name: "email_type",
          value: dpa ? "prephub_intake_dpa_welcome" : "prephub_intake_welcome",
        }],
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("Readiness email failed", response.status, result);
      return { ok: false, status: `http_${response.status}` };
    }
    return { ok: true, status: "sent", id: clean(result.id, 250) || null };
  } catch (error) {
    console.error("Readiness email failed", error);
    return { ok: false, status: "request_failed" };
  }
}

async function sendPrepHubLoginEmail(
  client:any,
  email: string,
  firstName: string,
  loginUrl: string,
  applicationCode?: string,
) {
  const apiKey = clean(Deno.env.get("RESEND_API_KEY"), 500);
  if (!apiKey) return { ok: false, status: "not_configured" };

  try {
    const publisher = await dpaEmailPublisher(client,email);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(12000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from: applicationCode ? "DPA Help Center <ready@mail.dpahelpcenter.com>" : "DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>",
        to: [email],
        reply_to: "info@dpahelpcenter.com",
        subject: applicationCode ? "Your DPA Help Center application sign-in code" : "Your secure PREPHUB login link",
        html: renderDpaAccessEmail(applicationCode ? "application-code" : "prephub",{
          ...publisher,firstName,code:applicationCode,accessUrl:loginUrl
        }),
        text: applicationCode ? `Your DPA Help Center application sign-in code is ${applicationCode}. If you did not request it, you can ignore this email.` : `${firstName || "Homebuyer"}, return to your PREPHUB.\n\nUse this secure one-time link to continue your homebuyer preparation:\n${loginUrl}\n\nIf you did not request this link, you can ignore this email.`,
        tags: [{ name: "email_type", value: "prephub_login_link" }],
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return { ok: false, status: `http_${response.status}` };
    return { ok: true, status: "sent", id: clean(result.id, 250) || null };
  } catch (_error) {
    return { ok: false, status: "request_failed" };
  }
}

async function dpaWelcomeWebinar(db:any, leadId:string) {
  const { data: settings, error: settingsError } = await db.from("prephub_autopilot_settings")
    .select("dpa_webinar").eq("id", true).single();
  if (settingsError || !settings?.dpa_webinar) return "";
  const webinar = settings.dpa_webinar;
  const { data: token, error: accessError } = await db.rpc("prephub_autopilot_webinar_link", {
    p_webinar: webinar, p_lead: leadId,
  });
  if (accessError || !token) return "";
  const destination = "https://www.dpahelpcenter.com/webinar/" + encodeURIComponent(webinar) + "#room=" + encodeURIComponent(token);
  const { data: tracked, error: trackingError } = await db.from("prephub_autopilot_video_links").upsert({
    lead_id: leadId, slot: "dpa_webinar", destination,
  }, { onConflict: "lead_id,slot" }).select("id").single();
  return !trackingError && tracked?.id
    ? "https://www.dpahelpcenter.com/prephub/video.html#" + encodeURIComponent(tracked.id)
    : destination;
}

async function renderDpaIntakeWelcome(db:any, lead:any, email:string,tracking?:Awaited<ReturnType<typeof emailActivity>>) {
  // 100% ready: the welcome email. The same words as the "ready" step in the DPA ready track.
  const publisher=await dpaEmailPublisher(db,email);
  const short=savingsShort(lead.assessment);
  if(short?.hold){
    const save=await savingsPage(db,lead.id).catch(()=>"https://www.dpahelpcenter.com/prephub/?view=savings");
    const note=renderDpaReadinessEmail("nosave",{...publisher,short,firstName:clean(lead.first_name,60)||"",savingsUrl:tracking?tracking.link(save):save});
    return {subject:note.subject,html:note.html,text:note.text,secureEntry:save.includes("open.html")};
  }
  const url=await application(db,lead.id).catch(()=>"");
  const high=url?priceHigh(lead.assessment):null;
  if(high){
    const note=renderDpaReadinessEmail("price",{...publisher,high,firstName:clean(lead.first_name,60)||"",applicationUrl:tracking?tracking.link(url):url});
    return {subject:note.subject,html:note.html,text:note.text,secureEntry:true};
  }
  const letter=renderDpaReadinessEmail("ready",{...publisher,short,firstName:clean(lead.first_name,60)||"",state:resolveDpaOfferState(lead),
    applicationUrl:url?(tracking?tracking.link(url):url):"https://www.dpahelpcenter.com/application/"});
  return {subject:letter.subject,html:letter.html,text:letter.text,secureEntry:Boolean(url)};
}

// One person, one PREPHUB.
async function alreadyHere(db:any,email:string,phone:string,first:string,last:string):Promise<{id:string,hint:string,opened:boolean}|null>{
  const {data,error}=await db.rpc("prephub_same_person",{p_email:email,p_phone:phone,p_first:first,p_last:last});
  if(error){console.error("Same person check unavailable",error.code);return null;}
  return data?.id?data:null;
}
// A note on the account they already have, so the team can see they came back with another email.
async function noteReturn(db:any,lead:string,door:string,email:string){
  const {error}=await db.from("integration_events").insert({lead_id:lead,integration:"prephub",event_type:"returned_other_email",status:"succeeded",response_payload:{door,email},attempted_at:new Date().toISOString()});
  if(error)console.error("Return note not saved",error.code);
}
// First email for leads who are not 100% ready: their score, and one way forward, into PREPHUB. No call.
async function renderLetsTalkEmail(db:any,lead:any,email:string,firstName:string,accessUrl:string,nextStep="",tracking?:Awaited<ReturnType<typeof emailActivity>>) {
  const planUrl=accessUrl||"https://www.dpahelpcenter.com/prephub/";
  const publisher=await dpaEmailPublisher(db,email);
  // The website matched them to FHA or a bank statement loan: say that, with the same numbers and the same next step.
  const loan=loanMatch(lead.assessment);
  if(loan){
    const track=(url:string)=>url&&tracking?tracking.link(url):url;
    const save=loan.letter==="fhasave";
    const go=await (save?savingsPage(db,lead.id):application(db,lead.id)).catch(()=>save?"https://www.dpahelpcenter.com/prephub/?view=savings":"https://www.dpahelpcenter.com/application/");
    const letter=renderDpaReadinessEmail(loan.letter,{...publisher,loan,firstName,planUrl,...(save?{savingsUrl:track(go)}:{applicationUrl:track(go)})});
    return {subject:letter.subject,html:letter.html,text:letter.text};
  }
  const score=Math.max(0,Math.min(100,Number(lead.current_readiness_score)||0));
  const subject=planSubject(firstName,score);
  // Ready for another program now: they can start right from the email.
  const match=lead.assessment?.program_match,start=Number(match?.now)>0?await application(db,lead.id).catch(()=>""):"";
  const v2=renderWelcomeV2({firstName,score,state:resolveDpaOfferState(lead),planUrl,unsubscribeUrl:publisher.unsubscribeUrl,subject,nextStep,match,applyUrl:start&&tracking?tracking.link(start):start});
  return {subject,html:v2.html,text:v2.text};
}

async function intakeReceiptKey(payload: Record<string, unknown>) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST" && req.method !== "PUT") return json({ error: "Method not allowed" }, 405, origin);
  let receipt: { key: string; lead: string } | null = null;
  let captured = false;
  let ownerTest = false;
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  async function saveReceipt(payload: unknown, saved: string | null = null, failure: string | null = null) {
    if (!receipt) return;
    const { error } = await supabase.rpc("prephub_intake_receipt", {
      p_key: receipt.key, p_lead: receipt.lead, p_payload: payload, p_saved: saved, p_failure: failure,
    });
    if (error) console.error("PREPHUB intake receipt write failed", error.code);
  }
  try {
    const raw = await req.text();
    if (raw.length>60000) return json({error:"Intake payload is too large"},413,origin);
    const payload = JSON.parse(raw);
    if (!payload || typeof payload!=="object" || Array.isArray(payload))
      return json({error:"Invalid intake payload"},400,origin);
    // They tapped the price that fits on their results. Only on the lead they just saved, with its email, and only down to the price worked out here.
    if (req.method === "POST" && payload.action === "fit_price") {
      const { data: found, error: findError } = await supabase.from("prephub_leads").select("id,home_price,assessment")
        .eq("lead_id", clean(payload.lead_id, 100)).eq("email", clean(payload.email, 320).toLowerCase()).maybeSingle();
      if (findError) throw findError;
      const sent = Date.parse(String(found?.assessment?.website_readiness_submitted_at || "")), high = priceHigh(found?.assessment);
      if (found && high && Date.now() - sent < 2 * 3600_000) {
        const { error: priceError } = await supabase.from("prephub_leads").update({ home_price: high.fit, estimated_dpa: Math.round(high.fit * 0.05), updated_at: new Date().toISOString(),
          assessment: { ...found.assessment, home_price: high.fit, estimated_dpa: Math.round(high.fit * 0.05), first_home_price: high.price, price_lowered_at: new Date().toISOString(),
            program_match: { ...(found.assessment.program_match || {}), apply: true, track: "" } } }).eq("id", found.id);
        if (priceError) throw priceError;
      }
      return json({ ok: true }, 200, origin);
    }
    if (req.method === "POST" && (payload.action === "send_login" || payload.action === "send_application_login")) {
      const applicationLogin = payload.action === "send_application_login";
      const callerWelcome = !applicationLogin && payload.template === "welcome";
      let callerLead: any = null;
      if (callerWelcome) {
        const expected = Deno.env.get("HELUX_API_KEY") || "", supplied = req.headers.get("x-helux-key") || "";
        let difference = expected.length ^ supplied.length;
        for (let i = 0; i < Math.max(expected.length, supplied.length); i++) difference |= (expected.charCodeAt(i) || 0) ^ (supplied.charCodeAt(i) || 0);
        if (!expected || !supplied || difference || !/^[a-f0-9-]{36}$/i.test(String(payload.caller_action_id || ""))) return json({ error: "Authorized call required" }, 401, origin);
        const call = await supabase.from("daisy_crm_actions").select("lead_id,status,created_at").eq("id", payload.caller_action_id).eq("kind", "call").in("status", ["executing", "submitted"]).maybeSingle();
        if (call.error || !call.data || !Number.isFinite(Date.parse(call.data.created_at)) || Date.now() - Date.parse(call.data.created_at) > 30 * 60_000) return json({ error: "Active approved call required" }, 403, origin);
        const person = await supabase.from("prephub_leads").select("id,lead_id,email,first_name,current_readiness_score,focus_areas").eq("id", call.data.lead_id).maybeSingle();
        if (person.error || !person.data || person.data.lead_id !== payload.lead_id) return json({ error: "Call recipient changed" }, 409, origin);
        callerLead = person.data;
      }
      const loginEmail = clean(callerWelcome ? callerLead.email : payload.email, 320).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail)) {
        return json({ error: "Enter a valid email address." }, 400, origin);
      }

      const { data: loginLead } = await supabase
        .from("prephub_leads")
        .select("id,lead_id,first_name,current_readiness_score,focus_areas,nurture_track,nurture_state,assessment,zip,phone")
        .eq("email", loginEmail)
        .match({...(payload.lead_id ? { lead_id: clean(payload.lead_id, 100) } : {}), ...(applicationLogin ? { nurture_track: "dpa" } : {})})
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!loginLead) return json(callerWelcome ? { error: "Call recipient unavailable" } : { ok: true }, callerWelcome ? 404 : 200, origin);
      if (callerWelcome) {
        const [{data: preferences,error: preferenceError},{data: operation,error: operationError}]=await Promise.all([
          supabase.from("prephub_contact_preferences").select("email_paused").eq("lead_id",loginLead.id).maybeSingle(),
          supabase.from("lead_operations").select("archived_at,deleted_at").eq("lead_id",loginLead.id).maybeSingle(),
        ]);
        if (preferenceError||operationError) return json({error:"Email preferences unavailable"},503,origin);
        if (preferences?.email_paused||operation?.archived_at||operation?.deleted_at)
          return json({error:"Email is paused or this lead is inactive"},403,origin);
        const prior = await supabase.from("lead_communications").select("provider_message_id").eq("lead_id", loginLead.id).eq("metadata->>daisy_call_action_id", payload.caller_action_id).eq("status", "sent").limit(1).maybeSingle();
        if (prior.error) return json({ error: "Email history unavailable" }, 503, origin);
        if (prior.data?.provider_message_id) return json({ ok: true, provider_accepted: true, duplicate: true }, 200, origin);
      }

      const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString();
      const { data: recentLogin } = await supabase
        .from("lead_communications")
        .select("id")
        .eq("lead_id", loginLead.id)
        .eq("template_key", "prephub_login_link")
        .gte("occurred_at", oneMinuteAgo)
        .limit(1)
        .maybeSingle();
      if (recentLogin) {
        return json({ error: "A login email was just sent. Please wait one minute before requesting another." }, 429, origin);
      }

      const loginParams = new URLSearchParams({
        lead: loginLead.lead_id,
        score: String(loginLead.current_readiness_score || 0),
      });
      if (!callerWelcome && payload.application_return === true && loginLead.nurture_track === "dpa") {
        loginParams.set("return_to", "application");
      }
      const loginFocusAreas = Array.isArray(loginLead.focus_areas) ? loginLead.focus_areas : [];
      for (const key of loginFocusAreas) {
        if (["credit", "dti", "job", "taxes"].includes(key)) loginParams.set(key, "1");
      }
      const redirectTo = `https://www.dpahelpcenter.com/prephub?${loginParams.toString()}`;
      const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
        type: "magiclink",
        email: loginEmail,
        options: { redirectTo },
      });
      if (linkError || !linkData.properties?.action_link) {
        return json({ error: "We could not create the login link. Please try again." }, 503, origin);
      }

      const applicationCode = applicationLogin ? linkData.properties.email_otp : undefined;
      if (applicationLogin && !/^\d+$/.test(applicationCode || "")) return json({ error: "We could not create a sign-in code. Please try again." }, 503, origin);
      const actionLink = new URL(linkData.properties.action_link);
      actionLink.searchParams.set("redirect_to", redirectTo);
      const welcomeScore = Number(loginLead.current_readiness_score) || 0;
      const sent = callerWelcome
        ? await sendPrepHubEmail(supabase, loginEmail, clean(loginLead.first_name, 100) || "Homebuyer", welcomeScore, loginFocusAreas.filter((area: string) => Object.hasOwn(taskCatalog, area)), actionLink.toString(), "daisy-welcome-" + payload.caller_action_id, loginLead.nurture_track==="dpa" ? await renderDpaIntakeWelcome(supabase,loginLead,loginEmail) : undefined,undefined,resolveDpaOfferState(loginLead))
        : await sendPrepHubLoginEmail(supabase, loginEmail, clean(loginLead.first_name, 100) || "Homebuyer", actionLink.toString(), applicationCode);
      const accepted = sent.ok && (!callerWelcome || ("id" in sent && !!sent.id));

      const audit = await supabase.from("lead_communications").insert({
        lead_id: loginLead.id,
        channel: "email",
        direction: "outbound",
        provider: "resend",
        template_key: "prephub_login_link",
        subject: callerWelcome ? "Your PREPHUB welcome and preparation plan" : applicationLogin ? "Your DPA Help Center application sign-in code" : "Your secure PREPHUB login link",
        summary: callerWelcome ? (accepted ? "Client-requested welcome email accepted by provider; delivery not confirmed" : "Client-requested welcome email failed or acceptance unconfirmed") : "Passwordless PREPHUB login link",
        status: accepted ? "sent" : "failed",
        provider_message_id: "id" in sent ? sent.id : null,
        metadata: { email_status: sent.status, ...(callerWelcome ? { daisy_call_action_id: payload.caller_action_id, client_requested: true, template: "welcome" } : {}) },
        occurred_at: new Date().toISOString(),
      });

      if (!accepted) return json({ error: "We could not send the login email. Please try again." }, 503, origin);
      return json(callerWelcome ? { ok: true, provider_accepted: true, audit_saved: !audit.error } : { ok: true }, 200, origin);
    }

    let leadId = clean(payload.lead_id, 100);
    const email = clean(payload.email, 320).toLowerCase();
    const firstName = clean(payload.first_name, 100);
    const lastName = clean(payload.last_name, 100);
    const phone = clean(payload.phone, 30).replace(/\D/g, "");
    const score = Math.max(0, Math.min(100, Number(payload.readiness_score) || 0));

    if (!/^DPA-[A-Za-z0-9-]+$/.test(leadId)) return json({ error: "Invalid lead ID" }, 400, origin);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Valid email required" }, 400, origin);
    if (!firstName || !lastName || phone.length < 10) return json({ error: "Complete contact information required" }, 400, origin);
    // PUT identifies contact-only intake. Older deployments reject it instead
    // of sending first-time-buyer results while the release rolls out.
    if (req.method === "PUT") {
      const state = clean(payload.state, 2);
      const city = clean(payload.city, 120);
      const zip = clean(payload.zip, 20);
      if (!leadId.startsWith("DPA-REPEAT-") || payload.first_home !== "no" ||
          state !== "FL" || city.length < 2 || !/^\d{5}$/.test(zip)) {
        return json({ error: "Complete repeat-buyer location details required" }, 400, origin);
      }

      const route = "repeat_buyer_review";
      // Sent twice, or already here under another email: keep the one we have.
      const { data: again, error: againError } = await supabase.from("prephub_leads").select("id,phone").eq("email", email).limit(20);
      if (againError) throw againError;
      const here = (again || []).find((p:any) => String(p.phone || "").replace(/\D/g, "").slice(-10) === phone.slice(-10));
      const other = here ? null : await alreadyHere(supabase, email, phone, firstName, lastName);
      if (here || other) {
        await noteReturn(supabase, here?.id || other!.id, "repeat_buyer", email);
        return json({ ok: true, lead_id: leadId, route, first_time_buyer: "no" }, 200, origin);
      }
      const { data: saved, error } = await supabase.from("prephub_leads").upsert({
        lead_id: leadId,
        email,
        first_name: firstName,
        last_name: lastName,
        phone,
        city,
        zip,
        route,
        assessment: {
          first_home: "no",
          first_time_buyer: "no",
          submit_type: "repeat_buyer_capture",
          source: fromFtHomebuyers(payload) ? "FT Homebuyers" : "DPA Help Center Desktop Funnel",
          state,
          city,
          zip,
          ...intakeAttribution(payload),
          voice_consent: intakeConsent(payload.voice_consent, phone, new Date().toISOString()),
          sms_consent: normalizeSmsConsent(payload.sms_consent, phone),
          marketing_email_consent: payload.marketing_email_consent,
        },
      }, { onConflict: "lead_id", defaultToNull: false })
        .select("lead_id,route,first_time_buyer:assessment->>first_time_buyer")
        .single();

      if (error) throw error;
      return json({ ok: true, ...saved }, 200, origin);
    }

    if (leadId.startsWith("DPA-REPEAT-")) return json({ error: "Invalid qualification lead ID" }, 400, origin);
    const cohortInput=payload.test_cohort;
    const reservedCohortId=leadId.startsWith("DPA-COHORT-");
    let cohort:any=null;
    if(reservedCohortId||cohortInput!==undefined){
      const supplied=req.headers.get("x-worker-secret")||"";
      const expected=(await supabase.rpc("prephub_autopilot_secret")).data||"";
      let mismatch=supplied.length^expected.length;
      for(let i=0;i<Math.max(supplied.length,expected.length);i++)
        mismatch|=(supplied.charCodeAt(i)||0)^(expected.charCodeAt(i)||0);
      const key=/^DPA-COHORT-(\d{12})-([1-8])$/.exec(leadId);
      if(!expected||mismatch||!key||cohortInput?.source!=="scheduled-production-test"||
         cohortInput?.is_test!==true||cohortInput.round_key!==key[1])
        return json({error:"Invalid cohort submission"},403,origin);
      const sample=Number(key[2]);
      const owner=sample<=2;
      const alias=sample===1?"doug100":sample===2?"doug75":"test"+String(sample-2).padStart(2,"0");
      const expectedPhone=owner?"6892828783":"555010"+String(sample).padStart(4,"0");
      const expectedScore=[100,75,0,25,50,75,100,50][sample-1];
      if(email!=="drtglobal+"+alias+"@gmail.com"||phone!==expectedPhone||score!==expectedScore||
         cohortInput.kind!==(owner?"owner":"fake"))
        return json({error:"Cohort contact or score does not match the approved sample"},400,origin);
      cohort={source:"scheduled-production-test",is_test:true,round_key:key[1],kind:owner?"owner":"fake",expected_score:expectedScore};
      if(!owner){
        payload.voice_consent={requested:false,disclosure_version:"2026-12-01",capture_method:"optional_web_checkbox"};
        payload.sms_consent={opted_in:false,disclosure_version:"2026-12-01"};
      }
    }
    // Only the authenticated server runner can mark a website intake as a test.
    delete payload.is_test;
    delete payload.owner_test;
    delete payload.test_cohort;
    ownerTest = email==="drtglobal@gmail.com" && (phone==="6892828783" || phone==="16892828783");
    if (ownerTest) payload.owner_test=true;
    if(cohort){payload.is_test=true;payload.test_cohort=cohort;}
    delete payload.manychat;
    Object.assign(payload, intakeAttribution(payload));
    const campaignSource = clean(payload.utm_source,150);
    payload.source = /^(ig|instagram|instagram\.com)$/i.test(campaignSource) ? "Instagram (website)" : fromFtHomebuyers(payload) ? "FT Homebuyers" : "DPA Help Center Desktop Funnel";
    payload.website_readiness_submitted_at = new Date().toISOString();

    // SMS permission is separate from phone/email contact details. Never infer opt-in.
    payload.sms_consent = normalizeSmsConsent(payload.sms_consent, phone);
    payload.voice_consent = intakeConsent(payload.voice_consent, phone, new Date().toISOString());

    const focusAreas = [] as Array<keyof typeof taskCatalog>;
    if (bool(payload.credit_ready ?? payload.credit_640_plus) === false) focusAreas.push("credit");
    if (bool(payload.income_ready ?? payload.income_70k_plus) === false) focusAreas.push("dti");
    if (bool(payload.job_history_2yrs) === false) focusAreas.push("job");
    if (bool(payload.tax_returns_2yrs) === false) focusAreas.push("taxes");

    receipt = { key: await intakeReceiptKey(payload), lead: leadId };
    await saveReceipt(payload).catch(() => console.warn("PREPHUB receipt staging unavailable"));
    // Returning person: update the lead we already have instead of creating a duplicate.
    // Only when BOTH the email and the phone match what is on file. Forms are not signed in, so a match on
    // one alone must never let a stranger change the contact details of someone else's lead. Booking pages (/info/, /ig-call/) only ask
    // in ranges, so their answers never overwrite exact numbers already on file,
    // and "Not sure" (0) never erases a real credit score.
    const row:any = {
      lead_id: leadId, email, first_name: firstName, last_name: lastName, phone,
      city: clean(payload.city, 120), zip: clean(payload.zip, 20),
      home_price: Math.max(0, Number(payload.home_price) || 0),
      estimated_dpa: Math.max(0, Number(payload.estimated_dpa) || 0),
      credit_score: Math.max(0, Math.min(850, Number(payload.credit_score) || 0)),
      household_income: Math.max(0, Number(payload.household_income) || 0),
      employment_history: clean(payload.employment_history, 200),
      tax_return_history: clean(payload.tax_return_history, 200),
      initial_readiness_score: score, current_readiness_score: score, focus_areas: focusAreas,
      route: clean(payload.route, 250), results_url: clean(payload.results_url, 1000), assessment: payload,
    };
    let keepPlan = false;
    if (!cohort) {
            const { data: prior } = await supabase.from("prephub_leads")
        .select("id,lead_id,user_id,email,phone,first_name,last_name,city,zip,home_price,estimated_dpa,credit_score,household_income,employment_history,tax_return_history,initial_readiness_score,current_readiness_score,focus_areas,route,results_url,assessment")
        .neq("lead_id", leadId).eq("email", email)
        .order("created_at", { ascending: true }).limit(10);
      const ten = (v:unknown) => String(v || "").replace(/\D/g, "").slice(-10);
      const matches = (prior || []).filter((p:any) => ten(p.phone).length === 10 && ten(p.phone) === ten(phone));
      const { data: ops, error: opsError } = matches.length ? await supabase.from("lead_operations").select("lead_id,archived_at,deleted_at,purging_at")
        .in("lead_id", matches.map((p:any) => p.id)) : { data: [], error: null };
      const hidden = new Set((ops || []).filter((o:any) => o.archived_at || o.deleted_at || o.purging_at).map((o:any) => o.lead_id));
      const active = opsError ? [] : matches.filter((p:any) => !hidden.has(p.id));
      // Prefer the lead they already signed in to.
      let old = active.find((p:any) => p.user_id) || active[0];
      // Same name and phone, different email: they already have a PREPHUB. Nothing is saved or changed until they prove it's theirs.
      const known = old ? null : await alreadyHere(supabase, email, phone, firstName, lastName);
      // Never opened, so that first email was never proved (often a typo). Today's answers and email take its place.
      if (known && !known.opened) {
        const first = await supabase.from("prephub_leads").select("id,lead_id,user_id,email,phone,first_name,last_name,city,zip,home_price,estimated_dpa,credit_score,household_income,employment_history,tax_return_history,initial_readiness_score,current_readiness_score,focus_areas,route,results_url,assessment").eq("id", known.id).is("user_id", null).maybeSingle();
        if (first.error) throw first.error;
        if (first.data) { old = first.data; payload.earlier_emails = [...(old.assessment?.earlier_emails || []), old.email]; }
      }
      if (known && !old) {
        await noteReturn(supabase, known.id, "website", email);
        captured = true;
        await saveReceipt(null, known.id).catch(() => console.warn("PREPHUB receipt confirmation unavailable"));
        return json({ existing: true, hint: known.hint, error: `You already have a PREPHUB under ${known.hint}. Use that email to open it.` }, 409, origin);
      }
      if (old) {
        // Booking pages, and anyone with a PREPHUB sign-in, keep the plan they already have.
        const ranged = Boolean(old.user_id) || /^\/(info|ig-call)\/?/.test(String(payload.landing_path || ""));
        const band = (n:number) => n < 580 ? 0 : n < 640 ? 1 : n < 700 ? 2 : 3;
        const oldCredit = Number(old.credit_score) || 0, newCredit = row.credit_score;
        row.lead_id = old.lead_id;
        row.phone = old.phone; row.first_name = old.first_name || firstName; row.last_name = old.last_name || lastName;
        row.credit_score = !newCredit ? oldCredit
          : ranged && oldCredit && band(oldCredit) === band(newCredit) ? oldCredit : newCredit;
        if (ranged) {
          keepPlan = true;
          for (const k of ["city","zip","home_price","estimated_dpa","household_income","employment_history","tax_return_history","route","results_url"])
            if (old[k] !== null && old[k] !== undefined && old[k] !== "" && old[k] !== 0) row[k] = old[k];
          for (const k of ["initial_readiness_score","current_readiness_score","focus_areas"]) row[k] = old[k];
          row.assessment = { ...(old.assessment || {}), credit_score: row.credit_score,
            latest_booking: payload,
            ...(payload.sms_consent?.opted_in === true ? { sms_consent: payload.sms_consent } : {}),
            ...(payload.voice_consent?.requested === true ? { voice_consent: payload.voice_consent } : {}), repeat_submissions: Number(old.assessment?.repeat_submissions || 0) + 1 };
        } else {
          row.assessment = { ...payload, credit_score: row.credit_score, earlier_lead_ids: [...(old.assessment?.earlier_lead_ids || []), leadId] };
        }
        row.updated_at = new Date().toISOString();
        if (receipt) receipt.lead = row.lead_id;
      }
    }
    const { data: lead, error: leadError } = await supabase
      .from("prephub_leads")
      .upsert(row, { onConflict: "lead_id" })
      .select("id,lead_id,first_name,current_readiness_score,nurture_track,nurture_state,assessment,zip,phone")
      .single();

    if (leadError) throw leadError;
    captured = true;
    await saveReceipt(null, lead.id).catch(() => console.warn("PREPHUB receipt confirmation unavailable"));
    leadId = lead.lead_id;

    if (!keepPlan) await supabase.from("preparation_tasks").delete().eq("lead_id", lead.id).eq("completed", false);
    if (!keepPlan && focusAreas.length) {
      const tasks = focusAreas.map((key) => ({
        lead_id: lead.id,
        task_key: key,
        ...taskCatalog[key],
        score_value: 20, // five parts, 20 points each
      }));
      const { error: taskError } = await supabase
        .from("preparation_tasks")
        .upsert(tasks, { onConflict: "lead_id,task_key" });
      if (taskError) throw taskError;
    }
    // Came through a realtor's personal link: tag the client to them. A problem here never blocks the saved lead.
    if (payload.partner_ref) {
      const { error: tagError } = await supabase.rpc("bdm_tag", { p_lead: lead.id, p_ref: clean(payload.partner_ref, 30), p_notice: clean(payload.partner_notice, 300) || null });
      if (tagError) console.error("Realtor link tag failed", tagError.code);
    }

    // The durable request is saved before third-party sync/email and survives
    // a browser navigation. The worker cron also picks up any pending request.
    let autoCall:any={status:cohort?'cohort_call_excluded':'not_requested'};
    if(!cohort&&!ownerTest)try{autoCall=await enqueueIntakeCall(supabase,lead.id);if(autoCall.job_id&&autoCall.status==='pending')EdgeRuntime.waitUntil(runIntakeCalls(supabase,autoCall.job_id).catch(error=>console.error('Intake call remains recorded for reconciliation',error.message)));}catch(error){console.error('Intake call enrollment unavailable',error instanceof Error?error.message:'Unknown');autoCall={status:'needs_review'};}
    const sendResultsEmail = async () => {
    const dpa=lead.nurture_track==="dpa";
    const tracking=await emailActivity(supabase,lead.id).catch(()=>undefined);
    const instagram=instagramHandoff(lead.assessment) && !cohort && !ownerTest;
    const letsTalkFirst=!instagram && score<100;
    const dpaWelcome=dpa && !instagram && !letsTalkFirst ? await renderDpaIntakeWelcome(supabase,lead,email,tracking) : undefined;
    let loginUrl="";
    if(!dpa) {
      try {
        const entry=await prephubEntry(supabase,lead.id);
        const tracked=tracking?.link(entry)||entry;
        const focus=focusAreas[0];
        const views={credit:"credit",dti:"income",job:"employment",taxes:"taxes"};
        const link=new URL(tracked);
        if(focus&&views[focus])link.searchParams.set("view",views[focus]);
        loginUrl=link.href;
      } catch {
        console.warn("PREPHUB intake could not issue a personal sign-in link");
      }
    }
    const handoff = instagram ? instagramEmail(firstName,
      dpa ? await prephubEntry(supabase,lead.id,"application") : loginUrl,
      await dpaEmailPublisher(supabase,email)) : undefined;
    let letsTalk:any;
    if(letsTalkFirst)try{
      const access=dpa?await prephubEntry(supabase,lead.id).catch(()=>""):loginUrl;
      letsTalk=await renderLetsTalkEmail(supabase,lead,email,firstName,access?(tracking?.link(access)||access):"",focusAreas[0]||"",tracking);
    }catch(error){console.error("Lets-talk email unavailable",error instanceof Error?error.message:"Unknown");}
    const override=handoff||letsTalk||dpaWelcome||(dpa&&letsTalkFirst?await renderDpaIntakeWelcome(supabase,lead,email,tracking):undefined);
    // Every welcome email ends with their own way back in.
    const back=loginUrl||await prephubEntry(supabase,lead.id).then(url=>tracking?.link(url)||url).catch(()=>"https://www.dpahelpcenter.com/prephub/");
    const result=dpa||loginUrl||letsTalk ? await sendPrepHubEmail(supabase, email,firstName,score,focusAreas,loginUrl,
      `intake-welcome-${lead.id}-${dpa?"dpa":"prephub"}`,override?addComeBack(override,back,email):undefined,tracking,resolveDpaOfferState(lead),dpa||Boolean(letsTalk)) : {ok:false,status:"temporarily_unavailable"};
    const emailSent=result.ok,emailStatus=result.status,emailProviderId="id" in result ? result.id : null;

    await supabase.from("lead_communications").insert({
      lead_id: lead.id,
      channel: "email",
      direction: "outbound",
      provider: "resend",
      template_key: letsTalk ? "prephub_intake_lets_talk" : dpa ? "prephub_intake_dpa_welcome" : "prephub_intake_welcome",
      subject: handoff?.subject || letsTalk?.subject || override?.subject || planSubject(firstName,score),
      summary: letsTalk ? "Welcome email: open PREPHUB" : dpa ? "DPA Help Center welcome email" : "Personal readiness preparation plan email",
      status: emailSent ? "sent" : "failed",
      provider_message_id: emailProviderId,
      metadata: { email_status: emailStatus, readiness_score: score, offer_state:resolveDpaOfferState(lead), secure_entry_link_sent: Boolean(emailSent&&(handoff||loginUrl||dpaWelcome?.secureEntry)), ...(cohort?{test:true,cohort_round:cohort.round_key}:{}) },
      occurred_at: new Date().toISOString(),
    });

    if(emailProviderId&&tracking)await tracking.bind(emailProviderId).catch(()=>{});
    await supabase.from("integration_events").insert({
      lead_id: lead.id,
      integration: "resend",
      event_type: score === 100 ? "ready_email" : "preparation_email",
      status: emailSent ? "succeeded" : "failed",
      external_id: emailProviderId,
      response_payload: { email_status: emailStatus },
      error_message: emailSent ? "" : emailStatus,
      attempted_at: new Date().toISOString(),
    });
    // The welcome text goes right behind the welcome email, not on the next half hour. Texting permission and quiet hours still decide.
    if(dpa&&emailSent&&!cohort&&!ownerTest){
      const {error}=await supabase.rpc("dpa_welcome_text_now",{p_lead:lead.id});
      if(error)console.error("Welcome text waits for the regular run",error.code);
    }
    };
    // Lead + call request are durable already. External systems must not keep
    // a buyer on the saving screen or delay the independent call worker.
    // A returning lead who only booked a call already has their welcome email.
    if (!keepPlan) EdgeRuntime.waitUntil(Promise.allSettled([sendResultsEmail()]).then(results => {
      for (const result of results) if (result.status === 'rejected') console.error('Intake background delivery failed', result.reason instanceof Error ? result.reason.message : 'Unknown');
    }));
    // Brand new here: they go straight into PREPHUB, no code. Anyone we already know signs in with a code.
    let enter="";
    if(!cohort&&!keepPlan&&payload.submit_type==="qualification_final"){
      const first=await supabase.rpc("prephub_first_visit",{p_lead:lead.id});
      if(first.error)console.error("First visit unavailable",first.error.code);else enter=String(first.data||"");
    }
    return json({ok:true,lead_id:leadId,email_sent:false,email_status:'queued',auto_call:autoCall,...(enter?{enter}:{})},200,origin);
  } catch (error) {
    const failure = typeof error === "object" && error && "code" in error ? String(error.code) : "capture_failed";
    console.error("PREPHUB intake failed", failure);
    if (receipt && !captured && !ownerTest) {
      await saveReceipt(null, null, failure).catch(() => console.error("PREPHUB capture alert could not be queued"));
    }
    return json({ error: "We could not save your PREPHUB plan. Please try again." }, 500, origin);
  }
});
