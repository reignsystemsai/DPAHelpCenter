// node --experimental-strip-types system/feed.test.mjs
import assert from 'node:assert'; import { kind, mapHome, sync, pageUrl } from './ft-homes/feed.ts';
const T = (n) => new Date(Date.UTC(2026, 10, 1) + n * 60000).toISOString();
const mk = (i, o = {}) => ({ ListingKey: 'K' + i, ListPrice: 300000 + i, City: 'Miami', StateOrProvince: 'FL', PostalCode: '33129', PropertyType: 'Residential', PropertySubType: 'Single Family Residence', StandardStatus: 'Active', ListOfficeName: 'Office', BedroomsTotal: 3, BathroomsFull: 2, BathroomsHalf: 1, LivingArea: 1500.4, StreetNumber: '1', StreetName: 'Main', StreetSuffix: 'St', UnitNumber: '2', Media: [{ Order: 2, MediaURL: 'https://x/2' }, { Order: 1, MediaURL: 'https://x/1' }], ModificationTimestamp: T(i), ...o });
const feed = { id: 'miami', provider: 'bridge', dataset: 'miamire', state: 'FL', skip: 0 };
const h = mapHome(mk(1), feed); assert.equal(h.address, '1 Main St #2'); assert.equal(h.baths, 2.5); assert.deepEqual(h.photos, ['https://x/1', 'https://x/2']); assert.equal(h.sqft, 1500);
for (const o of [{ PropertyType: 'Residential Lease' }, { StandardStatus: 'Closed' }, { InternetEntireListingDisplayYN: false }, { ListOfficeName: '' }, { MlgCanView: false }]) assert(mapHome(mk(1, o), feed).gone);
for (const s of ['Condominium', 'Condo/Coop', 'Manufactured Home', 'Mobile Home', 'Stock Cooperative', 'Duplex', 'Villa', '', null, 'Condo - Townhouse']) assert(mapHome(mk(1, { PropertySubType: s }), feed).gone, s);
for (const s of ['Single Family Residence', 'SingleFamilyResidence', 'Single Family Detached', 'Townhouse', 'Townhome', ['Townhouse']]) assert(!mapHome(mk(1, { PropertySubType: s }), feed).gone, String(s));
for (const o of [{ BodyType: ['Double Wide'] }, { StructureType: ['Manufactured House'] }, { Ownership: 'Condominium' }]) assert(mapHome(mk(1, o), feed).gone); assert.equal(kind(mk(1)), 'House');
const hid = mapHome(mk(1, { InternetAddressDisplayYN: false, Latitude: 1, Longitude: 2 }), feed); assert.equal(hid.address, 'Address not shared'); assert.equal(hid.lat, null);
assert(pageUrl({ ...feed, provider: 'mlsgrid', dataset: 'mfrmls' }, 200).includes("OriginatingSystemName%20eq%20'mfrmls'"));
for (const provider of ['bridge', 'trestle', 'mlsgrid']) {
  // 1,150 homes; 450 share one timestamp, which would trap a naive bookmark.
  let mls = Array.from({ length: 1150 }, (_, i) => mk(i, i > 300 && i <= 750 ? { ModificationTimestamp: T(301) } : {})); const homes = new Map(); let clock = Date.UTC(2026, 11, 1), calls = 0;
  const get = async (u, o) => { calls++; if (o.method === 'POST') { assert.equal(o.body.get('client_secret'), 's:e'); return Response.json({ access_token: 't' }); }
    assert.equal(o.headers.Authorization, 'Bearer ' + (provider === 'trestle' ? 't' : 'id:s:e')); const q = new URL(u).searchParams, f = q.get('$filter'), from = Date.parse(f.match(/ge (\S+)/)[1]), sk = +(q.get('$skip') || 0), top = +q.get('$top');
    const all = mls.filter((p) => Date.parse(p.ModificationTimestamp) >= from && (!f.includes("'Active'") || p.StandardStatus === 'Active')).sort((a, b) => a.ModificationTimestamp < b.ModificationTimestamp ? -1 : a.ModificationTimestamp > b.ModificationTimestamp ? 1 : 0);
    const value = all.slice(sk, sk + top), next = provider === 'mlsgrid' && sk + top < all.length ? { '@odata.nextLink': (() => { const n = new URL(u); n.searchParams.set('$skip', sk + top); return n.href; })() } : {}; return Response.json({ value, ...next }); };
  const db = { key: async () => 'id:s:e', save: async () => {}, put: async (r) => r.forEach((x) => homes.set(x.id, x)), drop: async (i) => i.forEach((x) => homes.delete(x)), sweep: async (b) => { for (const [k, v] of homes) if (v.seen_at < b) homes.delete(k); } };
  const f = { ...feed, id: provider, provider, error: null }, run = async () => { const r = await sync(f, db, get, 3, () => (clock += 1000)); assert(!r.error, r.error); };
  let n = 0; do { await run(); n++; } while (f.loading_since && n < 20); assert.equal(homes.size, 1150, provider + ' full load'); assert(n > 1);
  clock += 6e5; mls[5] = mk(5, { StandardStatus: 'Closed', ModificationTimestamp: new Date(clock).toISOString() }); mls[6] = mk(6, { ListPrice: 1e5, ModificationTimestamp: new Date(clock).toISOString() }); await run();
  assert.equal(homes.size, 1149); assert.equal(homes.get(provider + ':K6').price, 100000);
  mls = mls.filter((p) => p.ListingKey !== 'K9'); clock += 864e5; n = 0; do { await run(); n++; } while (f.loading_since && n < 20); assert(!homes.has(provider + ':K9'), 'vanished home comes down'); assert.equal(homes.size, 1148);
  const bad = await sync(f, db, async () => new Response('', { status: 401 }), 3, () => clock); assert.match(bad.error, /didn't accept/);
}
console.log('feed: pass');
