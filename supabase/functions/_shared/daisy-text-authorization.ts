export async function checkPersonalVaultText(req: Request, client: any, body: any) {
  const reply = (value: unknown, status = 200) =>
    Response.json(value, {status, headers: {"Cache-Control":"no-store"}});
  const actual = req.headers.get("x-helux-key") || "";
  const expected = Deno.env.get("HELUX_API_KEY") || "";
  let diff = actual.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) diff |= (actual.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  if (!expected || diff) return reply({error:"Authorized call required"}, 401);

  const {action_id,phone,brief} = body;
  if (typeof action_id !== "string" || typeof phone !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(action_id || "") ||
      !/^\+[1-9]\d{7,14}$/.test(phone || "") || !brief || typeof brief !== "object" ||
      Object.keys(brief).length !== 1 || (brief.item !== "prephub-sign-in" &&
      (typeof brief.message !== "string" || brief.message.length > 1600 || !brief.message.trim() ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(brief.message)))) {
    return reply({error:"Unknown vault item or malformed TEXT request"}, 422);
  }
  const {data,error} = await client.rpc("daisy_text_sms_allowed", {p_action_id:action_id,p_phone:phone,p_brief:brief});
  if (error) return reply({error:"Could not verify SMS eligibility"}, 503);
  return reply({allowed:data === true});
}
