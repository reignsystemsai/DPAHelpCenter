// The trusted Helix queue prepends the number from Doug's saved owner contacts.
// Match both names so a number found elsewhere in the command cannot be dialed.
export function ownerPersonalContactTarget(question) {
  const match = String(question).trim().match(
    /^Call ([\p{L}][\p{L}\p{M}.'’ -]{0,80}?) at (\+?[\d(). -]+) now\.\s+(?:Helix[,:]?\s+)?call my personal contact ([\p{L}][\p{L}\p{M}.'’ -]{0,80}?)\.?$/iu,
  );
  if (!match) return null;

  const [, resolvedName, rawPhone, requestedName] = match;
  const nameKey = (name) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  if (nameKey(resolvedName) !== nameKey(requestedName)) return null;

  let phone = rawPhone.replace(/\D/g, "");
  if (phone.length === 10 && !rawPhone.startsWith("+")) phone = "1" + phone;
  if (!rawPhone.startsWith("+") && (phone.length !== 11 || !phone.startsWith("1"))) return null;
  if (!/^[1-9]\d{7,14}$/.test(phone) || (phone.startsWith("1") && phone.length !== 11)) return null;
  return { name: resolvedName.trim(), phone: "+" + phone };
}

// One explicit number is allowed in the dial target. Summary routing stays in the
// owner request for the existing summary worker and is never spoken to the recipient.
export function helixCallBrief(request) {
  const text = String(request).trim();
  const direct = text.match(/^Call ([\p{L}][\p{L}\p{M}.'’ -]{0,80}?) at (\+?[0-9(). -]+) now\.(?:\s+([\s\S]+))?$/iu);
  if (!direct) return null;
  const [, name, rawPhone, rawBrief = ""] = direct;
  const phone = rawPhone.replace(/\D/g, "");
  const dial = phone.length === 10 && !rawPhone.startsWith("+") ? "1" + phone : phone;
  if (!/^[1-9]\d{7,14}$/.test(dial) || (dial.startsWith("1") && dial.length !== 11)) return null;
  if (!rawPhone.startsWith("+") && !/^1\d{10}$/.test(dial)) return null;

  if (/^(?:Helix[,:]?\s+)?call my personal contact\b/i.test(rawBrief)) {
    const target = ownerPersonalContactTarget(text);
    return target ? { ...target, message: "" } : null;
  }
  let brief = rawBrief.replace(/(?:^|\s+(?:and\s+)?)Text the summary(?: to \+?[\d(). -]+)?\.?$/i, "").trim();
  if (brief && !/^(?:say|message|ask)\s*:/i.test(brief)) return null;
  let vaultEmail;
  const vault = brief.match(/\s+Vault:\s+DPA welcome email to ([a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9.-]+\.[a-z]{2,})\.?$/i);
  if (/\s+Vault:/i.test(brief) && !vault) throw new Error("Name the approved DPA welcome email and one email address.");
  if (vault) {
    vaultEmail = { item: "dpa-welcome", address: vault[1].toLowerCase() };
    brief = brief.slice(0, vault.index).trim();
  }
  const message = brief.replace(/^(?:say|message|ask)\s*:\s*/i, "")
    .replace(/\s+Ask\s*:\s*/gi, "\n").trim();
  return { name, phone: "+" + dial, message, ...(vaultEmail ? { vaultEmail } : {}) };
}

// EMAIL is an explicit first command word. A normal brief mentioning email stays on v1.7.
export function helixEmailCallBrief(request) {
  const input = String(request).trim().replace(/^(?:Helix\s*[,.:]?\s+)?/i, "");
  if (!/^EMAIL\b/i.test(input)) return null;
  const text = input.replace(/\s+(?:and\s+)?Text the summary(?: to \+?[\d(). -]+)?\.?$/i, "");
  const match = text.match(/^EMAIL\s+call\s+([\p{L}][\p{L}\p{M}.'’ -]{0,80}?)\s+at\s+(\+?[\d(). -]+?)\s+(?:and\s+)?send\s+(?:the\s+)?(?:DPA(?:\s+Help Center)?\s+)?welcome email\s+to\s+([^\s@]+@[^\s@]+\.[a-z]+)\.?$/iu);
  if (!match) throw new Error("EMAIL calls need one phone number and the address for the approved DPA welcome email.");
  const [, name, supplied, address] = match;
  let digits = supplied.replace(/\D/g, "");
  if (digits.length === 10 && !supplied.startsWith("+")) digits = "1" + digits;
  if (!/^[1-9]\d{7,14}$/.test(digits) || (digits.startsWith("1") && digits.length !== 11)) throw new Error("Invalid EMAIL call number.");
  if (!supplied.startsWith("+") && !/^1\d{10}$/.test(digits)) throw new Error("An international call requires its country code.");
  const phone = "+" + digits;
  const message = "Doug asked me to send you our welcome email.";
  return { name, phone, message, vaultEmail:{item:"dpa-welcome",address:address.toLowerCase()}, voiceSection:"daisy-email",
    command:"Call " + name + " at " + phone + " now. Say: " + message };
}

// TEXT is a first command word. Incidental uses of "text" do not select the dedicated worker.
export function helixTextCallBrief(request) {
  const input = String(request).trim().replace(/^(?:Helix(?:\s*[,.:]\s*|\s+))?/i, "");
  if (!/^TEXT\s+call\b/i.test(input)) return null;
  const text = input.replace(/\s+(?:and\s+)?Text the summary(?: to \+?[\d(). -]+)?\.?$/i, "");
  const match = text.match(/^TEXT\s+call\s+([\p{L}][\p{L}\p{M}.'’ -]{0,80}?)\s+at\s+(\+?[\d(). -]+?)\s+(?:and\s+)?([\s\S]+)$/iu);
  if (!match) throw new Error("TEXT calls need one phone number and an approved item or exact message.");
  const [,name,supplied,instruction] = match;
  let digits = supplied.replace(/\D/g, "");
  if (digits.length === 10 && !supplied.startsWith("+")) digits = "1" + digits;
  if (!/^[1-9]\d{7,14}$/.test(digits) || (digits.startsWith("1") && digits.length !== 11)) throw new Error("Invalid TEXT call number.");
  if (!supplied.startsWith("+") && !/^1\d{10}$/.test(digits)) throw new Error("An international call requires its country code.");

  let vaultText;
  if (/^(?:send|text)\s+(?:(?:him|her|them|me)\s+)?(?:the\s+)?PREPHUB\s+(?:sign[- ]in\s+)?link\.?$/i.test(instruction)) {
    vaultText = {item:"prephub-sign-in"};
  } else {
    const literal = instruction.match(/^(?:send|text)\s+(?:(?:him|her|them|me)\s+)?(?:(?:the\s+)?(?:following\s+)?message\s*)?:?\s*(?:“([\s\S]*)”|"([\s\S]*)")\.?$/i);
    const message = literal?.[1] ?? literal?.[2];
    if (!message?.trim() || message.length > 1600) throw new Error("Name the approved PREPHUB sign-in link or quote the exact text.");
    vaultText = {message};
  }
  const phone = "+" + digits;
  const message = vaultText.item ? "Doug asked me to send you the PREPHUB sign-in link." : "Doug asked me to send you a text message.";
  return {name,phone,message,vaultText,voiceSection:"daisy-text",command:"Call " + name + " at " + phone + " now. Say: " + message};
}

export async function dispatchHelixPersonalContact(client, member, request, ticketId, { prepare, execute, clarify }) {
  const target = helixTextCallBrief(request) || helixEmailCallBrief(request) || helixCallBrief(request);
  if (!target) {
    if (/^(?:Helix[,:]?\s+)?call my personal contact\s+[\p{L}\p{M}.'’ -]+[.!]?$/iu.test(String(request).trim())) {
      await clarify();
      return { ok: true, answer: "What's the message?" };
    }
    return null;
  }
  if (member.role !== "owner" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ticketId || "")) {
    throw new Error("An authenticated owner call with a unique request ID is required.");
  }

  const saved = await client.from("daisy_crm_actions").select("*")
    .eq("id", ticketId).eq("created_by", member.user_id).maybeSingle();
  if (saved.error) throw saved.error;
  if (saved.data) return { ok: true, action: saved.data, answer: saved.data.provider_id
    ? "That call request has already been placed."
    : "That call request has already been recorded. Check its status before retrying." };

  if (!target.message) {
    await clarify();
    return { ok: true, answer: "What's the message?" };
  }
  const opening = "Hi! This is Daisy, Doug's digital assistant.";
  const purpose = target.message;
  const callRequest = target.command || request;
  const personalMode = globalThis.Deno?.env?.get('DAISY_PERSONAL_V2_FORWARD') || 'owner-smoke';
  const ownerSmoke = target.phone === '+13055189384' && purpose === 'Doug says thanks for your help today.';
  const voiceSection = target.voiceSection || (personalMode === 'live' || (personalMode === 'owner-smoke' && ownerSmoke) ? 'daisy-personal-v2' : undefined);
  const result = await prepare(client, member, {
    owner_request: callRequest,
    reason: purpose,
    recipient_name: target.name,
    phone: target.phone,
    personal_vault_email: target.voiceSection === "daisy-email" ? target.vaultEmail : undefined,
    ...(target.vaultText ? {personal_vault_text:target.vaultText} : {}),
    voice_section: voiceSection,
    content: {
      opening, objective: purpose, key_points: [purpose],
      script_text: opening + "\n" + purpose,
    },
  }, callRequest, ticketId);
  return execute(client, member, result.action, callRequest);
}
