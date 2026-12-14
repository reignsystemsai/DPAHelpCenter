const areaTags = Object.freeze({
  credit: "Path - Credit",
  income: "Path - Income",
  work: "Path - Work History",
  taxes: "Path - Taxes",
});

export function pathTags(areaKeys) {
  return [...new Set(areaKeys.filter(area => Object.hasOwn(areaTags, area)).map(area => areaTags[area]))];
}

export async function addPathTags(contact, areaKeys, apiKey, fetcher = fetch) {
  const desired = new Set(pathTags(areaKeys));
  if (!apiKey) return false;
  const subscriberId = Number(contact);
  if (!Number.isSafeInteger(subscriberId) || subscriberId <= 0) return false;
  const outcomes = await Promise.allSettled(Object.values(areaTags).map(async tag => {
    const method = desired.has(tag) ? "addTagByName" : "removeTagByName";
    const response = await fetcher("https://api.manychat.com/fb/subscriber/" + method, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ subscriber_id: subscriberId, tag_name: tag }),
      signal: AbortSignal.timeout(2500),
    });
    return response.ok && (await response.json()).status === "success";
  }));
  return outcomes.every(result => result.status === "fulfilled" && result.value);
}
