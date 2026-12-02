const brandPrepHub=(value:string)=>value.replace(/\bprep[ -]?hub\b/gi,"PREPHUB");
const site = "https://www.dpahelpcenter.com";
const bytes = new TextEncoder();
function base64Buffer(value: string) { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
async function hmac(key: Uint8Array, input: string) {
  const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, bytes.encode(input)));
}
export async function signedOptOut(email: string, serviceKey: string) {
  const hash = await hmac(bytes.encode(serviceKey), "prephub-unsubscribe-v1:" + email);
  return [...hash].map(value => value.toString(16).padStart(2, "0")).join("");
}
export async function verifyResend(headers: Headers, raw: string) {
  const secret = Deno.env.get("PREPHUB_RESEND_WEBHOOK_SECRET");
  const id = headers.get("svix-id");
  const time = headers.get("svix-timestamp");
  if (!secret?.startsWith("whsec_") || !id || !time || !/^\d+$/.test(time) || Math.abs(Date.now()/1000 - Number(time)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", base64Buffer(secret.slice(6)), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const message = bytes.encode(id + "." + time + "." + raw);
  for (const signature of (headers.get("svix-signature") || "").split(" ")) {
    if (!signature.startsWith("v1,")) continue;
    try {
      if (await crypto.subtle.verify("HMAC", key, base64Buffer(signature.slice(3)), message)) return true;
    } catch { /* Continue to the other signatures during rotation. */ }
  }
  return false;
}
const escape = (value: string) => String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]!));
function safeSocial(links: any) {
  return (Array.isArray(links) ? links : []).filter(link => typeof link?.label === "string" && /^https:\/\/[a-z][a-z\d.-]+(?::\d+)?(?:\/|$)/i.test(link?.url || ""));
}
async function checked(result: any) {
  if (result.error) throw new Error("Webinar email database operation failed");
  return result.data;
}
export async function sendWebinarMail(db: any, endpoint: URL, key: string, registrationId?: string) {
  const settings = await checked(await db.from("prephub_publisher_settings").select("*").eq("id", true).single());
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey || !Deno.env.get("PREPHUB_RESEND_WEBHOOK_SECRET") || !settings.mailing_address.trim() || !settings.nmls.trim()) return;
  const jobs = await checked(await (registrationId ? db.rpc("claim_prephub_webinar_confirmation", { p_registration: registrationId }) : db.rpc("claim_prephub_webinar_mail")));
  await Promise.all(jobs.map(async (job: any) => {
    const finish = async (fields: Record<string, unknown>) => await checked(await db.from("prephub_webinar_mail").update({ lease_until:null,...fields }).eq("id",job.id).eq("attempts",job.attempts));
    try {
      const registration = await checked(await db.from("webinar_registrations").select("*,webinars(title,duration_minutes,status,replay_hours)").eq("id",job.registration_id).single());
      const webinar = registration.webinars;
      const starts = new Date(registration.session_at);
      const ends = new Date(starts.getTime()+webinar.duration_minutes*60000);
      const now = Date.now();
      const isReminder = job.kind.startsWith("reminder");
      if (webinar.status !== "active" || !registration.lead_id ||
          (job.kind === "no_show" && (registration.attended_at || now >= ends.getTime()+webinar.replay_hours*3600000)) ||
          (isReminder && (now >= starts.getTime() || (job.kind === "reminder_24h" && now >= starts.getTime()-3600000)))) {
        await finish({status:"canceled"}); return;
      }
      const suppressed = await checked(await db.from("prephub_email_suppressions").select("email").eq("email",registration.email).maybeSingle());
      const prefs = await checked(await db.from("prephub_contact_preferences").select("email_paused").eq("lead_id",registration.lead_id).maybeSingle());
      if (suppressed || prefs?.email_paused) { await finish({ status:"canceled" }); return; }
      const room = site + "/webinar/?room=" + registration.access_token;
      const optOut = new URL(endpoint);
      optOut.search = new URLSearchParams({action:"unsubscribe",email:registration.email,sig:await signedOptOut(registration.email,key)}).toString();
      const calendar = new URL("https://calendar.google.com/calendar/render");
      const stamp = (date:Date) => date.toISOString().replace(/[-:]|\.\d+/g,"");
      calendar.search = new URLSearchParams({ action:"TEMPLATE", text:webinar.title, dates: stamp(starts)+"/"+stamp(ends), details:room }).toString();
      const subjects: Record<string,string> = { confirmed:"Your PREPHUB webinar registration", reminder_24h:"Tomorrow: your PREPHUB webinar", reminder_1h:"In one hour: your PREPHUB webinar", no_show:"Missed the PREPHUB webinar? Watch the replay" };
      const subject = subjects[job.kind];
      const linkLabel = job.kind === "no_show" ? "Watch the replay" : "Open your webinar room";
      const social = safeSocial(settings.social_links).map((link: any) => `<a href="${escape(link.url)}">${escape(link.label)}</a>`).join(" · ");
      const message = job.kind === "no_show" ? "Your replay is available for 24 hours after your scheduled session." : "Your webinar room displays the session in your local time.";
      const html = `<p>Hi ${escape(registration.first_name)},</p><p>${escape(brandPrepHub(webinar.title))}. ${message}</p><p><a href="${room}">${linkLabel}</a> · <a href="${escape(calendar.href)}">Add to calendar</a> · <a href="${site}/prephub">Log in to PREPHUB</a></p><hr><p>${social}</p><p>${escape(settings.business_name)} · NMLS #${escape(settings.nmls)} · Equal Housing Opportunity<br>${escape(settings.mailing_address)}</p><p><a href="${escape(optOut.href)}">Unsubscribe</a> · <a href="${site}/privacy/">Privacy</a> · <a href="${site}/sms-terms/">SMS terms</a></p>`;
      const existing = await checked(await db.from("lead_communications").select("provider_message_id").eq("provider","resend").eq("template_key","webinar_"+job.kind).contains("metadata",{mail_job:job.id}).limit(1).maybeSingle());
      if (existing?.provider_message_id) { await finish({status:"sent",provider_id:existing.provider_message_id}); return; }
      const response = await fetch("https://api.resend.com/emails", {
        method:"POST", signal:AbortSignal.timeout(15000), headers:{ Authorization:"Bearer "+apiKey,"Content-Type":"application/json","Idempotency-Key":"prephub-webinar-"+job.id },
        body:JSON.stringify({ from:brandPrepHub(Deno.env.get("RESEND_FROM_EMAIL") || "DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>"),
          to:[registration.email], reply_to:"info@dpahelpcenter.com", subject, html,
          headers:{"List-Unsubscribe":"<"+optOut.href+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"} }),
      });
      if (!response.ok) throw new Error("Resend rejected webinar message");
      const result = await response.json();
      if (!result.id) throw new Error("Missing Resend message ID");
      await checked(await db.from("lead_communications").insert({lead_id:registration.lead_id,channel:"email",direction:"outbound",provider:"resend",
        template_key:"webinar_"+job.kind,subject,summary:subject,status:"sent",provider_message_id:result.id,metadata:{mail_job:job.id}}));
      await finish({status:"sent",provider_id:result.id});
    } catch {
      await finish(job.attempts<4 ? {status:"pending",due_at:new Date(Date.now()+120000).toISOString()} : {status:"failed"});
    }
  }));
}
