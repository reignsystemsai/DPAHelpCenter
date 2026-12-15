import { renderNurtureEmail } from "../../../manager/nurture-templates.mjs";
import { signedOptOut } from "./webinar-email.ts";

const item = "dpa-welcome";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function authenticated(req: Request) {
  const actual = req.headers.get("x-helux-key") || "";
  const expected = Deno.env.get("HELUX_API_KEY") || "";
  let diff = actual.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) diff |= (actual.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  return expected.length > 0 && diff === 0;
}

export async function sendPersonalVaultEmail(req: Request, client: any, body: any) {
  const reply = (value: unknown, status = 200) => Response.json(value, {status, headers: {"Cache-Control":"no-store"}});
  if (!authenticated(req)) return reply({error:"Authorized call required"}, 401);
  const actionId = String(body.action_id || "");
  const address = String(body.address || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(actionId) ||
      body.item !== item || address.length > 254 || !emailPattern.test(address)) {
    return reply({error:"Unknown vault item or invalid address"}, 422);
  }
  const {data: call, error} = await client.from("daisy_crm_actions").select("lead_id,kind,status,payload,created_at")
    .eq("id", actionId).eq("kind", "call").maybeSingle();
  if (error) return reply({error:"Could not verify the call"}, 503);
  const authorized = call?.payload?.personal_vault_email;
  if (!call || call.lead_id || call.payload.call_mode !== "direct_number" || call.payload.voice_section !== "daisy-email" ||
      !["executing","submitted"].includes(call.status) ||
      !(Date.now() - Date.parse(call.created_at) < 30 * 60_000) ||
      authorized?.item !== item || authorized.address !== address) {
    return reply({error:"Address and item must match Doug's active approved call"}, 403);
  }
  const [{data: blocked,error: suppressionError},{data: publisher,error: publisherError}] = await Promise.all([
    client.from("prephub_email_suppressions").select("email").eq("email", address).limit(1).maybeSingle(),
    client.from("prephub_publisher_settings").select("business_name,mailing_address").eq("id",true).single(),
  ]);
  if (suppressionError || publisherError || !publisher?.mailing_address) return reply({error:"Email configuration unavailable"}, 503);
  if (blocked) return reply({error:"This email address is suppressed"}, 403);
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!apiKey || !serviceKey) return reply({error:"Email provider unavailable"}, 503);

  const unsubscribe = new URL(Deno.env.get("SUPABASE_URL") + "/functions/v1/webinar-public");
  unsubscribe.search = new URLSearchParams({action:"unsubscribe",email:address,sig:await signedOptOut(address,serviceKey)}).toString();
  const message = renderNurtureEmail(item,{
    firstName: call.payload.recipient?.name || "", business: publisher.business_name,
    address: publisher.mailing_address, unsubscribe: unsubscribe.href, stage:"ready",
    applicationURL:"https://www.dpahelpcenter.com/application/",
  });
  const response = await fetch("https://api.resend.com/emails", {
    method:"POST",
    headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json","Idempotency-Key":"daisy-personal-welcome-" + actionId},
    body:JSON.stringify({
      from:"DPA Help Center <ready@mail.dpahelpcenter.com>", reply_to:"help@dpahelpcenter.com",
      to:[address], subject:message.subject, html:message.html,
      ...(message.text ? {text:message.text} : {}),
      headers:{"List-Unsubscribe":"<" + unsubscribe.href + ">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"},
      tags:[{name:"flow",value:"daisy_personal_dpa_welcome"}],
    }), signal:AbortSignal.timeout(12000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.id !== "string") return reply({error:"Email was not accepted"}, 502);
  return reply({ok:true,id:data.id,status:"accepted"});
}
