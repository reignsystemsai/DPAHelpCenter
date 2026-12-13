const messaging = "https://messaging.twilio.com";
const content = "https://content.twilio.com/v1/Content";
const serviceName = "Helix Approvals";
const fallback = "+16892681400";
const contentName = "dpa_owner_approval_yes_no";
const senderAddress = /^rcs:[a-z0-9_@.-]{1,140}$/i;
const serviceSid = /^MG[0-9a-f]{32}$/i;
const contentSid = /^HX[0-9a-f]{32}$/i;
const link = "https://www.dpahelpcenter.com/a/#AAAAAAAAAAAAAAAAAAAAAA";
const types = {
  "twilio/card": {
    body: "{{1}}",
    actions: [
      { type: "QUICK_REPLY", title: "YES", id: "approval:yes:{{2}}", chip_list: true },
      { type: "QUICK_REPLY", title: "NO", id: "approval:no:{{2}}", chip_list: true },
    ],
  },
  "twilio/text": { body: "{{1}}\nTap to answer YES or NO:\n{{3}}" },
};

export class RcsSetupError extends Error {
  constructor(stage, status, code) {
    super(stage);
    this.stage = stage;
    this.status = status;
    this.code = code;
  }
}

function twilioCall(account, token) {
  const authorization = "Basic " + btoa(account + ":" + token);
  return async function call(stage, url, body, allowNotFound = false) {
    const json = body && !(body instanceof URLSearchParams);
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { authorization, ...(json ? { "content-type": "application/json" } : {}) },
      body: json ? JSON.stringify(body) : body,
      redirect: "error",
      signal: AbortSignal.timeout(9000),
    }).catch(() => null);
    if (!response) throw new RcsSetupError(stage, 0, null);
    if (allowNotFound && response.status === 404) return null;
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) throw new RcsSetupError(stage, response.status, Number(result?.code) || null);
    return result;
  };
}

export async function setupApprovalRcs({ account, token, senderSid, webhook }) {
  const call = twilioCall(account, token);
  const services = messaging + "/v1/Services";
  const sender = await call("read sender", messaging + "/v2/Channels/Senders/" + senderSid, undefined, true);
  const address = sender?.sender_id ?? sender?.sender;
  if (sender && (sender.sid !== senderSid || !senderAddress.test(address ?? ""))) {
    throw new RcsSetupError("verify RCS sender", 409, null);
  }
  const phone = await call("verify fallback number", "https://api.twilio.com/2010-04-01/Accounts/" + account +
    "/IncomingPhoneNumbers.json?" + new URLSearchParams({ PhoneNumber: fallback }));
  if (!phone.incoming_phone_numbers?.some((number) => number.phone_number === fallback && number.capabilities?.sms)) {
    throw new RcsSetupError("verify fallback number", 409, null);
  }
  const [assigned, named] = await Promise.all([
    call("check existing sender assignment", services + "?" + new URLSearchParams({ SenderSidQuery: senderSid })),
    call("find dedicated service", services + "?" + new URLSearchParams({ FriendlyNameQuery: serviceName, PageSize: "100" })),
  ]);
  const matches = named.services?.filter((service) => service.friendly_name === serviceName) ?? [];
  if (matches.length > 1 || assigned.services?.some((service) => service.friendly_name !== serviceName)) {
    throw new RcsSetupError("verify isolation from other messaging services", 409, null);
  }
  const serviceFields = new URLSearchParams({
    FriendlyName: serviceName, Usecase: "notifications", InboundRequestUrl: webhook,
    InboundMethod: "POST", UseInboundWebhookOnNumber: "false",
  });
  let service = matches[0] ?? assigned.services?.[0];
  if (service && !serviceSid.test(service.sid ?? "")) throw new RcsSetupError("verify dedicated service", 409, null);
  if (!service || service.inbound_request_url !== webhook || service.inbound_method !== "POST" ||
      service.use_inbound_webhook_on_number !== false) {
    service = await call("configure dedicated service", service ? services + "/" + service.sid : services, serviceFields);
  }
  if (!serviceSid.test(service.sid ?? "") || service.inbound_request_url !== webhook) {
    throw new RcsSetupError("verify dedicated service webhook", 409, null);
  }
  const pool = services + "/" + service.sid + "/ChannelSenders";
  const listing = await call("check dedicated sender pool", pool);
  if (listing.channel_senders?.some((entry) => entry.sid !== senderSid)) {
    throw new RcsSetupError("verify dedicated sender pool", 409, null);
  }
  let member = listing.channel_senders?.find((entry) => entry.sid === senderSid);
  if (!member) member = await call("attach RCS sender", pool, new URLSearchParams({ Sid: senderSid }));
  if (member.sid !== senderSid || !senderAddress.test(member.sender ?? "") || (address && address !== member.sender)) {
    throw new RcsSetupError("verify attached sender address", 409, null);
  }

  let page = new URL(content + "?PageSize=100");
  let template;
  while (page && !template) {
    const result = await call("find approval template", page.href);
    template = result.contents?.find((entry) => entry.friendly_name === contentName);
    page = result.meta?.next_page_url ? new URL(result.meta.next_page_url, page) : null;
    if (page && (page.origin !== "https://content.twilio.com" || page.pathname !== "/v1/Content")) {
      throw new RcsSetupError("verify template pagination", 409, null);
    }
  }
  if (!template) {
    template = await call("create approval template", content, {
      friendly_name: contentName, language: "en",
      variables: { "1": "Test an approval", "2": "AAAAAAAAAAAAAAAAAAAAAA", "3": link }, types,
    });
  }
  const chipList = template.types?.["twilio/card"];
  if (!contentSid.test(template.sid ?? "") || chipList?.body !== types["twilio/card"].body ||
      chipList.actions?.length !== 2 || !types["twilio/card"].actions.every((expected, i) => {
        const action = chipList.actions[i];
        return action?.id === expected.id && action.title === expected.title && action.type === expected.type &&
          action.chip_list !== false;
      }) || template.types?.["twilio/text"]?.body !== types["twilio/text"].body) {
    throw new RcsSetupError("verify approval template", 409, null);
  }
  return { sender: member.sender, service: service.sid, content: template.sid, sms_fallback: fallback };
}

export async function readApprovalRcsMessage({ account, token, messageSid }) {
  const call = twilioCall(account, token);
  const msg = await call("read test message", "https://api.twilio.com/2010-04-01/Accounts/" + account +
    "/Messages/" + messageSid + ".json");
  return { from: msg.from, status: msg.status, code: msg.error_code ?? null };
}

export async function findApprovalRcsReceipt({ account, token, approval, service }) {
  const call = twilioCall(account, token);
  const messages = "https://api.twilio.com/2010-04-01/Accounts/" + account + "/Messages.json";
  const result = await call("find approval test receipt", messages + "?PageSize=100");
  const submitted = Date.parse(approval.created_at);
  return (result.messages ?? []).filter((msg) =>
    msg.messaging_service_sid === service && msg.direction === "outbound-api" &&
    ["+16892828783", "rcs:+16892828783"].includes(msg.to) &&
    Math.abs(Date.parse(msg.date_created) - submitted) <= 120_000 &&
    (msg.body === "" || msg.body == null || msg.body.startsWith(approval.summary))
  ).map((msg) => ({ sid: msg.sid, from: msg.from, status: msg.status, code: msg.error_code ?? null }));
}
