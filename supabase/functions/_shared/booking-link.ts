// Personal booking link for one lead. leadleve-booking verifies the same signature,
// so only leads who submitted their information can book a call.
export async function bookingLink(leadId: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("book:" + leadId)));
  const sig = Array.from(mac.slice(0, 8)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return "https://www.dpahelpcenter.com/book/?t=" + leadId + "." + sig;
}
