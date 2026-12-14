import { nextPrepHubWebinar, PREPHUB_TIME_ZONE } from "../../../manager/prephub-webinar-schedule.mjs";

const programs = Object.freeze({
  FL: "DPA_Card_Florida.png",
  GA: "DPA_Card_Georgia.png",
});
const eventDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: PREPHUB_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function publicStorageBase(value) {
  if (typeof value !== "string") return null;

  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (
    url.protocol !== "https:" || !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname) ||
    url.username || url.password || url.port || url.search || url.hash ||
    !/^\/storage\/v1\/object\/public\/[\w-]+(?:\/[\w-]+)*\/?$/.test(url.pathname)
  ) return null;

  return url.href.replace(/\/$/, "") + "/";
}

async function verifiedPng(url, fetchAsset) {
  try {
    const response = await fetchAsset(url, {
      method: "HEAD",
      redirect: "error",
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok && /^image\/png(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
      return url;
    }
  } catch {
    // A missing or unavailable card can never block the text invite.
  }
  return null;
}

export async function cardsForState(state, {
  now = Date.now(),
  storageBaseUrl,
  fetchAsset = fetch,
} = {}) {
  const startsAt = nextPrepHubWebinar(now);
  const parts = Object.fromEntries(eventDate.formatToParts(startsAt).map(({ type, value }) => [type, value]));
  const liveCardDate = `${parts.year}-${parts.month}-${parts.day}`;
  const base = publicStorageBase(storageBaseUrl);
  const program = Object.hasOwn(programs, state) ? programs[state] : null;
  const [programImageUrl, liveImageUrl] = base && program ? await Promise.all([
    verifiedPng(base + program, fetchAsset),
    verifiedPng(base + `DPA_Live_${state}_${liveCardDate}.png`, fetchAsset),
  ]) : [null, null];

  return {
    program_image_url: programImageUrl,
    live_image_url: liveImageUrl,
    live_card_date: liveCardDate,
  };
}
