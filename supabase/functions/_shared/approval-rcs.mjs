export function approvalRcsConfig(config) {
  if (
    config?.tester_confirmed !== true ||
    !/^rcs:[a-z0-9_@.-]{1,140}$/i.test(config.sender ?? "") ||
    !/^MG[0-9a-f]{32}$/i.test(config.service ?? "") ||
    !/^HX[0-9a-f]{32}$/i.test(config.content ?? "")
  ) return null;
  return config;
}

export function approvalRcsChip(form) {
  let payload = form.get("ButtonPayload");
  if (!payload) {
    try {
      const context = JSON.parse(form.get("ChannelMetadata") ?? "{}").data?.context;
      payload = context?.buttonPayload ?? context?.suggestionResponse?.postbackData;
    } catch {
      return null;
    }
  }
  const match = typeof payload === "string" && /^approval:(yes|no):([A-Za-z0-9_-]{22})$/.exec(payload);
  return match ? { decision: match[1].toUpperCase(), token: match[2] } : null;
}
