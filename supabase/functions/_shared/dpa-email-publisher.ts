import { signedOptOut } from "./webinar-email.ts";

export async function dpaEmailPublisher(db: any, recipient: string) {
  const { data, error } = await db.from("prephub_publisher_settings")
    .select("business_name,mailing_address,nmls").eq("id",true).single();
  if (error || !data?.mailing_address?.trim()) throw new Error("DPA publisher mailing address is unavailable");
  const email = recipient.trim().toLowerCase();
  const unsubscribe = new URL(Deno.env.get("SUPABASE_URL") + "/functions/v1/webinar-public");
  unsubscribe.search = new URLSearchParams({
    action:"unsubscribe",email,sig:await signedOptOut(email,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)
  });
  return {business:data.business_name,address:data.mailing_address,nmls:data.nmls,unsubscribeUrl:unsubscribe.href};
}

export function dpaUnsubscribeHeaders(url: string) {
  return {"List-Unsubscribe": "<" + url + ">", "List-Unsubscribe-Post":"List-Unsubscribe=One-Click"};
}
