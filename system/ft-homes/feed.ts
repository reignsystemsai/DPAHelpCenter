// @ts-nocheck
// Reads homes from an MLS over the RESO standard. Each provider differs only in its address, its login and a few query rules.
export const PROVIDERS = {
  bridge: { base: (d) => `https://api.bridgedataoutput.com/api/v2/OData/${encodeURIComponent(d)}`, top: 200, order: true },
  trestle: { base: () => "https://api.cotality.com/trestle/odata", token: "https://api.cotality.com/trestle/oidc/connect/token", top: 200, order: true, expand: "Media" },
  mlsgrid: { base: () => "https://api.mlsgrid.com/v2", top: 200, expand: "Media", system: true },
};
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const str = (v, n = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);

// Only houses and townhomes. Condos, manufactured and mobile homes, duplexes and anything the MLS doesn't label stay out, even when they're filed under another type.
const said = (v) => (Array.isArray(v) ? v.join(" ") : typeof v === "string" ? v : v && typeof v === "object" ? Object.keys(v).filter((k) => v[k]).join(" ") : "").toLowerCase().replace(/[^a-z]/g, "");
export function kind(p) {
  const sub = said(p.PropertySubType); if (/condo|coop|cooperative|manufactured|mobile|modular|timeshare|apartment|duplex|triplex|quadruplex|multi/.test(sub)) return null;
  if (/manufactured|mobilehome|singlewide|doublewide|condo/.test([p.StructureType, p.BodyType, p.ArchitecturalStyle, p.OwnershipType, p.Ownership].map(said).join(" "))) return null;
  return /townho/.test(sub) ? "Townhome" : /singlefamily|^house$|^detached$/.test(sub) ? "House" : null;
}
// One listing in, one home out. Null means it can't be shown: rentals, land, sold, or the seller said no internet.
export function mapHome(p, feed, now = new Date().toISOString()) {
  const key = str(p.ListingKey ?? String(p.ListingKeyNumeric ?? ""), 100); if (!key) return null;
  const id = `${feed.id}:${key}`, price = num(p.ListPrice), gone = { id, gone: true };
  if (p.MlgCanView === false || p.InternetEntireListingDisplayYN === false || p.PropertyType !== "Residential" || p.StandardStatus !== "Active" || !price || price < 1000 || !str(p.City) || !str(p.ListOfficeName)) return gone;
  if (!kind(p)) return { ...gone, type: true };
  const hide = p.InternetAddressDisplayYN === false;
  const line = str(p.UnparsedAddress) || [p.StreetNumber, p.StreetDirPrefix, p.StreetName, p.StreetSuffix, p.StreetDirSuffix].filter(Boolean).join(" ") + (p.UnitNumber ? ` #${p.UnitNumber}` : "");
  const photos = (Array.isArray(p.Media) ? p.Media : []).filter((m) => /^https:\/\//.test(m.MediaURL || "") && (!m.MediaCategory || /photo|image/i.test(m.MediaCategory))).sort((a, b) => (a.Order ?? 0) - (b.Order ?? 0)).slice(0, 25).map((m) => m.MediaURL);
  const half = num(p.BathroomsHalf) || 0, full = num(p.BathroomsFull);
  return { id, feed_id: feed.id, sample: false, kind: kind(p), price: Math.round(price), beds: num(p.BedroomsTotal), baths: num(p.BathroomsTotalDecimal) ?? (full !== null ? full + half / 2 : num(p.BathroomsTotalInteger)), sqft: num(p.LivingArea) && Math.round(num(p.LivingArea)),
    address: hide || !line.trim() ? "Address not shared" : line.split(",")[0].trim(), city: str(p.City, 80), state: str(p.StateOrProvince, 2) || feed.state, zip: str(String(p.PostalCode ?? ""), 5), lat: hide ? null : num(p.Latitude), lng: hide ? null : num(p.Longitude),
    photos, brokerage: str(p.ListOfficeName), list_agent: str(p.ListAgentFullName), list_phone: str(p.ListOfficePhone, 40) || str(p.ListAgentDirectPhone, 40), listing_id: str(p.ListingId, 60), about: str(p.PublicRemarks, 3000), status: "Active", modified_at: p.ModificationTimestamp || now, seen_at: now };
}
export async function login(feed, key, get = fetch) {
  const P = PROVIDERS[feed.provider]; if (!P.token) return key;
  const at = key.indexOf(":"), r = await get(P.token, { method: "POST", signal: AbortSignal.timeout(15000), headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "client_credentials", scope: "api", client_id: key.slice(0, at), client_secret: key.slice(at + 1) }) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw Error("The MLS didn't accept that login."); return j.access_token;
}
export function pageUrl(feed, top) {
  const P = PROVIDERS[feed.provider], q = [`ModificationTimestamp ge ${new Date(feed.cursor || "2000-01-01").toISOString()}`];
  if (P.system) q.unshift(`OriginatingSystemName eq '${feed.dataset.replace(/'/g, "''")}'`); else q.push("PropertyType eq 'Residential'");
  if (feed.loading_since) q.push("StandardStatus eq 'Active'"); // the full load needs homes for sale only; updates need every change so sold homes come down
  const u = [`$filter=${encodeURIComponent(q.join(" and "))}`, `$top=${top}`]; if (P.order) u.push("$orderby=ModificationTimestamp"); if (P.expand) u.push(`$expand=${P.expand}`); if (feed.skip) u.push(`$skip=${feed.skip}`);
  return `${P.base(feed.dataset)}/Property?${u.join("&")}`;
}
export async function page(feed, bearer, top, get = fetch) {
  const url = feed.next_url || pageUrl(feed, top); if (new URL(url).host !== new URL(PROVIDERS[feed.provider].base("x")).host) throw Error("The MLS sent an unexpected address.");
  const r = await get(url, { headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json" }, signal: AbortSignal.timeout(30000) });
  if (r.status === 429) throw Error("The MLS asked us to slow down. We'll try again shortly."); if (r.status === 401 || r.status === 403) throw Error("The MLS didn't accept that key."); if (!r.ok) throw Error(`The MLS answered with an error (${r.status}).`);
  const j = await r.json(); if (!Array.isArray(j.value)) throw Error("The MLS sent something we couldn't read."); return j;
}
// Moves the bookmark. Several homes can share one timestamp, so a full page that never moves forward steps ahead instead of looping.
export function advance(feed, j, top) {
  const last = j.value.at(-1)?.ModificationTimestamp, full = j.value.length >= top || !!j["@odata.nextLink"];
  if (!full) return { done: true, cursor: last || feed.cursor, skip: 0, next_url: null };
  if (last && Date.parse(last) > Date.parse(feed.cursor || "2000-01-01")) return { done: false, cursor: last, skip: 0, next_url: null };
  return j["@odata.nextLink"] ? { done: false, cursor: feed.cursor, skip: 0, next_url: j["@odata.nextLink"] } : { done: false, cursor: feed.cursor, skip: feed.skip + j.value.length, next_url: null };
}
// `db` needs: key, save(feed fields), put(homes), drop(ids), sweep(before). A full load runs daily to catch homes that vanished.
export async function sync(feed, db, get = fetch, pages = 8, now = () => Date.now()) {
  try {
    if (!feed.loading_since && (!feed.loaded_at || now() - Date.parse(feed.loaded_at) > 864e5)) { Object.assign(feed, { loading_since: new Date(now()).toISOString(), cursor: null, skip: 0, next_url: null }); await db.save(feed); }
    const top = PROVIDERS[feed.provider].top, bearer = await login(feed, await db.key(), get), stop = now() + 40000; let seen = 0;
    for (let i = 0; i < pages && now() < stop; i++) {
      const j = await page(feed, bearer, top, get), rows = j.value.map((p) => mapHome(p, feed, new Date(now()).toISOString())).filter(Boolean);
      const keep = new Map(rows.filter((r) => !r.gone).map((r) => [r.id, r])), gone = rows.filter((r) => r.gone).map((r) => r.id);
      if (keep.size) await db.put([...keep.values()]); if (gone.length) await db.drop(gone); seen += j.value.length;
      const a = advance(feed, j, top); Object.assign(feed, { cursor: a.cursor, skip: a.skip, next_url: a.next_url });
      if (a.done) {
        if (feed.loading_since) { await db.sweep(feed.loading_since); Object.assign(feed, { cursor: new Date(Date.parse(feed.loading_since) - 36e5).toISOString(), loaded_at: new Date(now()).toISOString(), loading_since: null }); }
        break;
      }
      await db.save(feed);
    }
    Object.assign(feed, { synced_at: new Date(now()).toISOString(), error: null }); await db.save(feed); return { seen };
  } catch (e) { feed.error = String(e?.message || e).slice(0, 200); feed.synced_at = new Date(now()).toISOString(); await db.save(feed); return { error: feed.error }; }
}
