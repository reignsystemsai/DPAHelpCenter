import {renderDpaReadinessEmail} from "../../../manager/dpa-readiness-templates.mjs";
import {prephubEntry} from "../_shared/prephub-entry.ts";
import {emailActivity} from "../_shared/prephub-email-activity.ts";
import {enqueueIntakeCall,runIntakeCalls} from '../_shared/automatic-intake-calls.ts';
import {intakeConsent,intakePhone} from '../_shared/intake-call-policy.ts';
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { normalizeSmsConsent } from "../_shared/sms-consent.ts";
import { instagramIcon } from "./instagram-icon.ts";
import { nurtureLeadContext, reel01EmailHtml, reel01EmailText, renderNurtureEmail } from "../../../manager/nurture-templates.mjs";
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

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]!);
}

const prepHubWebinarId = "7cc7ff7d-cba0-4192-88cb-ce6870ad9152";
const prepHubWebinarUrl = `https://www.dpahelpcenter.com/webinar/${prepHubWebinarId}`;
const prepHubWebinarButtonTitle = "See how to get to 100%";
const prepHubWebinarButtonSubtitle = "Watch the 2-minute PREPHUB intro";
const douglasInstagramUrl = "https://www.instagram.com/douglasrthompson/";
const prepHubIntroduction = "PREPHUB turns your score into a personal plan for buying your first home. Watch the two-minute intro, then log in and take your first step.";
const firstTimeBuyerPrograms = [
  { state: "Florida", amount: "$35,000", name: "Florida Hometown Heroes" },
  { state: "Georgia", amount: "$12,500", name: "Georgia Dream PEN/CHOICE" },
];
const assistanceAvailability = "Program rules and funding availability apply.";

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

function preparationEmailHtml(
  firstName: string,
  score: number,
  focusAreas: Array<keyof typeof taskCatalog>,
  loginUrl: string,
) {
  const safeFirstName = escapeHtml(firstName);
  const safeLoginUrl = escapeHtml(loginUrl);
  const focusDetails: Record<keyof typeof taskCatalog, { title: string; description: string }> = {
    credit: {
      title: "Prepare your credit",
      description: "Strengthen your credit profile and work toward the 640+ range used by many DPA programs.",
    },
    dti: {
      title: "Improve your debt-to-income position",
      description: "Review your income, monthly debts, and buying power so you know exactly what to work on.",
    },
    job: {
      title: "Document your work history",
      description: "Organize your stable work, school, military, or other qualifying income history.",
    },
    taxes: {
      title: "Prepare your tax records",
      description: "Gather the tax returns and income records your homebuying team may need to review.",
    },
  };
  const areas: Array<keyof typeof taskCatalog> = focusAreas.length
    ? focusAreas
    : ["credit", "dti", "job", "taxes"];
  const focusRows = areas.map((key, index) => {
    const item = focusDetails[key];
    const bottomPadding = index > 0 && index === areas.length - 1 ? "18px" : "9px";
    return `<tr>
      <td width="42" valign="top" style="padding:9px 0 ${bottomPadding} 18px;">
        <div style="width:32px;height:32px;line-height:32px;border-radius:50%;background:#081f5c;color:#ffffff;text-align:center;font-size:13px;font-weight:900;">${index + 1}</div>
      </td>
      <td valign="top" style="padding:9px 18px ${bottomPadding} 10px;">
        <div style="margin:0 0 3px;font-size:15px;font-weight:900;color:#081f5c;">${escapeHtml(item.title)}</div>
        <div style="font-size:13px;line-height:1.5;color:#52617c;">${escapeHtml(item.description)}</div>
      </td>
    </tr>`;
  });

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Your personal PREPHUB plan</title>
  </head>
  <body style="margin:0;background:#eef2f8;font-family:Arial,Helvetica,sans-serif;color:#081f5c;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#eef2f8;">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:640px;background:#ffffff;border-radius:20px;overflow:hidden;">
            <tr>
              <td align="center" style="padding:24px 20px 20px;background:#f6f8fb;border-bottom:1px solid #e4e9f1;">
                <div style="font-size:40px;line-height:1.05;font-weight:900;letter-spacing:.5px;color:#081f5c;">PREP<span style="color:#d22630;">HUB</span></div>
                <div style="margin-top:6px;font-size:13px;line-height:1.35;font-weight:700;color:#52617c;">by DPA Help Center</div>
              </td>
            </tr>
            <tr>
              <td style="padding:26px 30px 36px;">
                <h1 style="margin:0 0 20px;font-size:30px;line-height:1.1;font-weight:900;color:#081f5c;">${safeFirstName}, you&rsquo;re not denied. <span style="color:#d22630;">You&rsquo;re just a little unprepared.</span></h1>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 26px;background:#eef5ff;border-radius:16px;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                        <tr>
                          <td style="font-size:16px;line-height:1.35;font-weight:900;color:#081f5c;">Your first-time homebuyer readiness score is</td>
                          <td align="right" style="font-size:24px;font-weight:900;color:#d22630;">${score}%</td>
                        </tr>
                      </table>
                      <div style="height:10px;margin-top:11px;background:#d9e2ef;border-radius:99px;overflow:hidden;">
                        <div style="width:${score}%;height:10px;background:#d22630;border-radius:99px;"></div>
                      </div>
                    </td>
                  </tr>
                </table>

                <h2 style="margin:0 0 8px;font-size:24px;line-height:1.2;color:#081f5c;">You&rsquo;re closer than you think.</h2>
                <p style="margin:0 0 15px;font-size:16px;line-height:1.5;color:#52617c;">${prepHubIntroduction}</p>
                  <a href="${prepHubWebinarUrl}" style="display:block;margin:0 0 24px;padding:15px 10px;border-radius:10px;background:#d22630;color:#ffffff;text-align:center;text-decoration:none;line-height:1.3;">
                    <strong style="display:block;font-size:20px;">${prepHubWebinarButtonTitle}</strong>
                    <span style="display:block;margin-top:3px;font-size:14px;font-weight:700;">${prepHubWebinarButtonSubtitle}</span>
                  </a>

                <div style="margin:0 0 16px;padding:14px 16px;border-radius:12px;background:#fff3f4;color:#203765;font-size:14px;line-height:1.45;">
                  <h2 style="margin:0 0 8px;font-size:17px;color:#081f5c;">Down payment / closing costs assistance</h2>
                  ${firstTimeBuyerPrograms.map(({ state, amount, name }) => `<p style="margin:0 0 6px;"><strong>${state} · Up to ${amount}</strong> through ${name} for those who qualify.</p>`).join("")}
                  <p style="margin:0;font-size:13px;">${assistanceAvailability}</p>
                </div>

                <h2 style="margin:0 0 10px;font-size:19px;line-height:1.2;font-weight:900;color:#081f5c;">What to work on first</h2>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f6f8fb;border-radius:16px;">
                  ${focusRows[0]}
                  <tr>
                    <td colspan="2" style="padding:3px 18px 14px;">
                      <a href="${safeLoginUrl}" style="display:block;padding:12px;border:1px solid #081f5c;border-radius:10px;color:#081f5c;text-align:center;text-decoration:none;font-size:16px;line-height:1.3;font-weight:800;">Log in to PREPHUB</a>
                    </td>
                  </tr>
                  ${focusRows.slice(1).join("")}
                </table>

                ${reel01EmailHtml}
                <p style="margin:18px 0 0;text-align:center;"><a href="${douglasInstagramUrl}" aria-label="Instagram" style="display:inline-block;padding:8px;"><img src="cid:${instagramIcon.content_id}" alt="Instagram" width="30" height="30" style="display:block;border:0;"></a></p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:19px 24px 22px;background:#f6f8fb;font-size:11px;line-height:1.5;color:#8792a6;">Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary.</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function preparationEmailText(
  firstName: string,
  score: number,
  focusAreas: Array<keyof typeof taskCatalog>,
  loginUrl: string,
) {
  const focusDetails: Record<keyof typeof taskCatalog, string> = {
    credit: "Prepare your credit: strengthen your credit profile and work toward the 640+ range used by many DPA programs.",
    dti: "Improve your debt-to-income position: review your income, monthly debts, and buying power.",
    job: "Document your work history: organize your stable work, school, military, or other qualifying income history.",
    taxes: "Prepare your tax records: gather the tax returns and income records your homebuying team may need to review.",
  };
  const areas: Array<keyof typeof taskCatalog> = focusAreas.length
    ? focusAreas
    : ["credit", "dti", "job", "taxes"];
  const [firstFocus, ...otherFocus] = areas.map((key, index) => `${index + 1}. ${focusDetails[key]}`);

  return `PREPHUB by DPA Help Center

${firstName}, you're not denied. You're just a little unprepared.

Your first-time homebuyer readiness score is ${score}%.

You’re closer than you think.
${prepHubIntroduction}

${prepHubWebinarButtonTitle}
${prepHubWebinarButtonSubtitle}
${prepHubWebinarUrl}

DOWN PAYMENT / CLOSING COSTS ASSISTANCE
${firstTimeBuyerPrograms.map(({ state, amount, name }) => `${state} · Up to ${amount} through ${name} for those who qualify.`).join("\n")}
${assistanceAvailability}

WHAT TO WORK ON FIRST
${firstFocus}

Log in to PREPHUB
${loginUrl}
${otherFocus.length ? `\n${otherFocus.join("\n")}\n` : ""}

Instagram
${douglasInstagramUrl}

${reel01EmailText}

Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary.`;
}

async function sendPrepHubEmail(
  email: string,
  firstName: string,
  score: number,
  focusAreas: Array<keyof typeof taskCatalog>,
  loginUrl: string,
  idempotencyKey?: string,
  dpaWelcome?: {subject:string;html:string},
  tracking?: Awaited<ReturnType<typeof emailActivity>>,
) {
  const apiKey = clean(Deno.env.get("RESEND_API_KEY"), 500);
  if (!apiKey) {
    console.error("Readiness email skipped: RESEND_API_KEY is missing.");
    return { ok: false, status: "not_configured" };
  }

  try {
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
        subject: dpaWelcome ? dpaWelcome.subject : `${firstName}, your ${score}% PREPHUB plan is ready`,
        html: tracking?.html(dpaWelcome?.html||preparationEmailHtml(firstName,score,focusAreas,loginUrl))||
          dpaWelcome?.html||preparationEmailHtml(firstName,score,focusAreas,loginUrl),
        ...(!dpaWelcome ? {text:preparationEmailText(firstName, score, focusAreas, loginUrl)} : {}),
        tags: [{
          name: "email_type",
          value: dpaWelcome ? "prephub_intake_dpa_welcome" : "prephub_intake_welcome",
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
  email: string,
  firstName: string,
  loginUrl: string,
  applicationCode?: string,
) {
  const apiKey = clean(Deno.env.get("RESEND_API_KEY"), 500);
  if (!apiKey) return { ok: false, status: "not_configured" };

  const safeFirstName = escapeHtml(firstName || "Homebuyer");
  const safeLoginUrl = escapeHtml(loginUrl);
  try {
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
        html: applicationCode ? `<p>Enter this one-time code on the DPA Help Center application page:</p><p><strong>${escapeHtml(applicationCode)}</strong></p><p>If you did not request this code, you can ignore this email.</p>` : `<!doctype html><html><body style="margin:0;background:#eef2f8;font-family:Arial,Helvetica,sans-serif;color:#081f5c;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" style="padding:24px 12px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#fff;border-radius:20px;overflow:hidden;"><tr><td align="center" style="padding:28px 24px;background:#081f5c;color:#fff;"><div style="font-size:25px;font-weight:900;">DPA HELP CENTER</div><div style="width:135px;height:5px;margin:9px auto;background:#d22630;border-radius:99px;"></div><div style="font-size:11px;font-weight:800;letter-spacing:2.4px;color:#dce9ff;">HOMEBUYER PREPHUB</div></td></tr><tr><td style="padding:32px 30px 36px;"><h1 style="margin:0 0 12px;font-size:28px;line-height:1.15;">${safeFirstName}, return to your PREPHUB.</h1><p style="margin:0 0 24px;font-size:15px;line-height:1.55;color:#52617c;">Use the secure button below to continue your homebuyer preparation. This link can only be used once.</p><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="border-radius:10px;background:#d22630;"><a href="${safeLoginUrl}" style="display:inline-block;padding:15px 22px;color:#fff;text-decoration:none;font-size:14px;font-weight:900;">LOG IN TO MY HOMEBUYER PREPHUB</a></td></tr></table><p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#71809a;">If you did not request this link, you can ignore this email.</p></td></tr></table></td></tr></table></body></html>`,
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
  const {data:publisher,error}=await db.from("prephub_publisher_settings")
    .select("business_name,mailing_address").eq("id",true).single();
  if(error||!publisher?.mailing_address)throw Error("DPA publisher is not configured");
  const url=new URL(Deno.env.get("SUPABASE_URL")+"/functions/v1/webinar-public");
  url.search=new URLSearchParams({action:"unsubscribe",email:email.trim().toLowerCase(),
    sig:await signedOptOut(email.trim().toLowerCase(),Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)}).toString();
  let application="https://www.dpahelpcenter.com/application/",secureEntry=false;
  try{
    const link=new URL(await prephubEntry(db,lead.id,"application"));
    const referral=await db.rpc("prephub_issue_application_ref",{p_lead:lead.id});
    if(!referral.error&&referral.data)link.searchParams.set("ref",referral.data);
    application=tracking?.link(link.href)||link.href;
    secureEntry=true;
  }catch{}
  const workshop=await dpaWelcomeWebinar(db,lead.id);
  if(!workshop) {
    return {...renderNurtureEmail("dpa-welcome",{
      ...nurtureLeadContext(lead),stage:"ready",applicationURL:application,business:publisher.business_name,
      address:publisher.mailing_address,unsubscribe:url.href
    }),secureEntry};
  }
  return {...renderDpaReadinessEmail("ready",{
    firstName:lead.first_name,workshopUrl:workshop,applicationUrl:application,unsubscribeUrl:url.href,
    business:publisher.business_name,address:publisher.mailing_address
  }),secureEntry};
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST" && req.method !== "PUT") return json({ error: "Method not allowed" }, 405, origin);
  try {
    const payload = await req.json();
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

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
        .select("id,lead_id,first_name,current_readiness_score,focus_areas,nurture_track,nurture_state")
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
        ? await sendPrepHubEmail(loginEmail, clean(loginLead.first_name, 100) || "Homebuyer", welcomeScore, loginFocusAreas.filter((area: string) => Object.hasOwn(taskCatalog, area)), actionLink.toString(), "daisy-welcome-" + payload.caller_action_id, loginLead.nurture_track==="dpa" ? await renderDpaIntakeWelcome(supabase,loginLead,loginEmail) : undefined)
        : await sendPrepHubLoginEmail(loginEmail, clean(loginLead.first_name, 100) || "Homebuyer", actionLink.toString(), applicationCode);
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
          !["FL", "GA"].includes(state) || city.length < 2 || !/^\d{5}$/.test(zip)) {
        return json({ error: "Complete repeat-buyer location details required" }, 400, origin);
      }

      const route = "repeat_buyer_review";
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
          source: "DPA Help Center Desktop Funnel",
          state,
          city,
          zip,
          utm_source: clean(payload.utm_source, 150),
          utm_campaign: clean(payload.utm_campaign, 150),
          utm_medium: clean(payload.utm_medium, 150),
          utm_content: clean(payload.utm_content, 150),
          utm_term: clean(payload.utm_term, 150),
          landing_path: clean(payload.landing_path, 160),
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
    delete payload.test_cohort;
    if(cohort){payload.is_test=true;payload.test_cohort=cohort;}
    delete payload.manychat;
    if (payload.source === "Instagram (ManyChat)") delete payload.source;

    // SMS permission is separate from phone/email contact details. Never infer opt-in.
    payload.sms_consent = normalizeSmsConsent(payload.sms_consent, phone);
    payload.voice_consent = intakeConsent(payload.voice_consent, phone, new Date().toISOString());

    const focusAreas = [] as Array<keyof typeof taskCatalog>;
    if (bool(payload.credit_640_plus) === false) focusAreas.push("credit");
    if (bool(payload.income_70k_plus) === false) focusAreas.push("dti");
    if (bool(payload.job_history_2yrs) === false) focusAreas.push("job");
    if (bool(payload.tax_returns_2yrs) === false) focusAreas.push("taxes");

    const { data: lead, error: leadError } = await supabase
      .from("prephub_leads")
      .upsert({
        lead_id: leadId,
        email,
        first_name: firstName,
        last_name: lastName,
        phone,
        city: clean(payload.city, 120),
        zip: clean(payload.zip, 20),
        home_price: Math.max(0, Number(payload.home_price) || 0),
        estimated_dpa: Math.max(0, Number(payload.estimated_dpa) || 0),
        credit_score: Math.max(0, Math.min(850, Number(payload.credit_score) || 0)),
        household_income: Math.max(0, Number(payload.household_income) || 0),
        employment_history: clean(payload.employment_history, 200),
        tax_return_history: clean(payload.tax_return_history, 200),
        initial_readiness_score: score,
        current_readiness_score: score,
        focus_areas: focusAreas,
        route: clean(payload.route, 250),
        results_url: clean(payload.results_url, 1000),
        assessment: payload,
      }, { onConflict: "lead_id" })
      .select("id,lead_id,first_name,current_readiness_score,nurture_track,nurture_state")
      .single();

    if (leadError) throw leadError;
    leadId = lead.lead_id;

    await supabase.from("preparation_tasks").delete().eq("lead_id", lead.id).eq("completed", false);
    if (focusAreas.length) {
      const tasks = focusAreas.map((key) => ({
        lead_id: lead.id,
        task_key: key,
        ...taskCatalog[key],
        score_value: 25,
      }));
      const { error: taskError } = await supabase
        .from("preparation_tasks")
        .upsert(tasks, { onConflict: "lead_id,task_key" });
      if (taskError) throw taskError;
    }

    // The durable request is saved before third-party sync/email and survives
    // a browser navigation. The worker cron also picks up any pending request.
    let autoCall:any={status:cohort?'cohort_call_excluded':'not_requested'};
    if(!cohort)try{autoCall=await enqueueIntakeCall(supabase,lead.id);if(autoCall.job_id&&autoCall.status==='pending')EdgeRuntime.waitUntil(runIntakeCalls(supabase,autoCall.job_id).catch(error=>console.error('Intake call remains recorded for reconciliation',error.message)));}catch(error){console.error('Intake call enrollment unavailable',error instanceof Error?error.message:'Unknown');autoCall={status:'needs_review'};}
    const sendResultsEmail = async () => {
    const dpa=lead.nurture_track==="dpa";
    const tracking=await emailActivity(supabase,lead.id).catch(()=>undefined);
    const dpaWelcome=dpa ? await renderDpaIntakeWelcome(supabase,lead,email,tracking) : undefined;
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
    const result=dpa||loginUrl ? await sendPrepHubEmail(email,firstName,score,focusAreas,loginUrl,
      `intake-welcome-${lead.id}-${dpa?"dpa":"prephub"}`,dpaWelcome,tracking) : {ok:false,status:"temporarily_unavailable"};
    const emailSent=result.ok,emailStatus=result.status,emailProviderId="id" in result ? result.id : null;

    await supabase.from("lead_communications").insert({
      lead_id: lead.id,
      channel: "email",
      direction: "outbound",
      provider: "resend",
      template_key: dpa ? "prephub_intake_dpa_welcome" : "prephub_intake_welcome",
      subject: dpaWelcome?.subject || `${firstName}, your ${score}% PREPHUB plan is ready`,
      summary: dpa ? "DPA Help Center welcome email" : "Personal readiness preparation plan email",
      status: emailSent ? "sent" : "failed",
      provider_message_id: emailProviderId,
      metadata: { email_status: emailStatus, readiness_score: score, secure_entry_link_sent: Boolean(emailSent&&(loginUrl||dpaWelcome?.secureEntry)), ...(cohort?{test:true,cohort_round:cohort.round_key}:{}) },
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

    };
    // Lead + call request are durable already. External systems must not keep
    // a buyer on the saving screen or delay the independent call worker.
    EdgeRuntime.waitUntil(Promise.allSettled([sendResultsEmail()]).then(results => {
      for (const result of results) if (result.status === 'rejected') console.error('Intake background delivery failed', result.reason instanceof Error ? result.reason.message : 'Unknown');
    }));
    return json({ok:true,lead_id:leadId,email_sent:false,email_status:'queued',auto_call:autoCall},200,origin);
  } catch (error) {
    console.error("PREPHUB intake failed", error);
    return json({ error: "We could not save your PREPHUB plan. Please try again." }, 500, origin);
  }
});
