// Everything the app knows comes from the ft-homes function. Before launch it answers with made-up homes and people.
import * as Files from 'expo-document-picker';
import * as Photos from 'expo-image-picker';
const URL_ = process.env.EXPO_PUBLIC_API || 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/ft-homes';

export type Home = { id: string; sample: boolean; price: number; beds: number | null; baths: number | null; sqft: number | null; address: string; city: string; state: string; zip: string | null; lat: number | null; lng: number | null; photos: string[]; brokerage: string; about: string | null; feed_id: string | null; listing_id: string | null; gone?: boolean;
  kind?: string | null; taxes?: number | null; hoa?: number | null; year_built?: number | null; lot?: number | null; garage?: number | null; pool?: boolean | null; listed_on?: string | null; opens?: { from: string; to: string }[]; cut?: number | null; cut_at?: string | null; tour_url?: string | null; monthly?: number | null };
export type Rate = { rate: number; on: string | null };
export type Full = { home: Home & { tax_year: number | null; plans: string[]; schools: { elementary?: string; middle?: string; high?: string; district?: string } | null; details: [string, string][]; flood: string | null }; history: { day: string; what: string; price: number }[]; near: Home[]; rate: Rate };
export type Spot = { name: string; address: string; lat: number; lng: number };
export type Search = { id: string; name: string; want: Record<string, unknown>; on: boolean };
export type Kit = { homes: Home[]; news: { kind: 'add' | 'new' | 'cut' | 'open'; home: Home; why: string; fresh: boolean }[]; searches: Search[]; push: boolean };
export type Group = { code: string; agent: { first: string; name: string; photo: string | null; mine: boolean } | null; people: { name: string; me: boolean }[]; notes: { id: number; name: string; me: boolean; body: string; home: string | null; at: string }[]; homes: { home: Home; by: string[]; on: string | null }[] };
export type Feed = { id: string; name: string; note: string | null; logo: string | null; on: string | null };
export type Slot = { at: string; day: string; time: string };
export type Showing = Slot & { id: string; status: 'pending' | 'accepted' | 'confirmed'; home: string; h: Home; tour: string | null; cal: string | null; address: string };
export type Who = { first: string; photo?: string | null; full?: string; agent: { first: string; name: string; photo: string | null; cities: string[] } | null; kept?: boolean; met?: boolean; rate?: { id: string; first: string; photo: string | null; address: string } | null; signed: boolean; agreement: { text: string; pay: string } | null; shared: string[]; showings: Showing[]; token?: string; changed?: boolean };
export type Pro = { id: string; name: string; person: string; phone?: string; website: string | null; listed?: boolean; areas?: string | null; online?: string | null };
export type Mate = { role: string; name: string; state: string; done: boolean; pro?: Pro | null; choices?: Pro[] };
export type Step = { id: string; title: string; about: string; pros: string[]; done: boolean; due?: string | null };
export type Doc = { kind: string; name: string; shared: boolean; lender?: boolean; theirs?: boolean; file: string | null; on: string | null };
export type Docs = { files: Doc[]; lender: { identity: number; pay: number; bank: number; tax: number }; theirs?: { name: string; company: string; state: 'checking' | 'agreeing' | 'verified' | 'declined' } | null; consent?: string; outside?: boolean };
export type Msg = { me: 'client' | 'agent'; body: string; at: string };
export type Board = { name: string; photo?: string | null; score?: { n: number; stars: number; on_time: number | null; helpful: number | null; again: number | null } | null; role: string; hours: { weekday: number; opens: string; closes: string }[]; open: Slot[]; showings: (Slot & { id: string; h: Home; status: string; client: string; phone: string | null; address: string; city: string; price: number; listing: { office: string; agent: string | null; phone: string | null } })[]; clients: { id: string; first: string; phone: string; status?: string; last: { sender: string; body: string } | null; files: Doc[]; steps: Step[]; saved: { id: string; address: string; city: string; price: number; gone: boolean }[]; together?: { people: string[]; homes: { id: string; address: string; city: string; price: number; gone: boolean; by: string[]; on: string | null }[] } | null }[] };
export class Problem extends Error { locked = false; signin = false; sign = false; }

// Inside RealtorLeve or the Manager, every request also says which realtor and which client it is for.
export const desk: { on: Record<string, unknown> | null } = { on: null };
export async function call<T>(action: string, body: Record<string, unknown> = {}, url = URL_, wait = 20000): Promise<T> {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), wait);
  const r = await fetch(url, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, app: true, ...(process.env.EXPO_PUBLIC_NEXT ? { next: true } : {}), ...body, ...desk.on }) }).catch(() => null).finally(() => clearTimeout(t));
  if (!r) throw new Problem("We couldn't connect. Check your signal and try again.");
  const j = await r.json().catch(() => ({})); if (r.ok) return j as T;
  throw Object.assign(new Problem(j.error || 'Something went wrong. Please try again.'), { locked: !!j.locked, signin: !!j.signin, sign: !!j.sign });
}
// Offers, signatures, and who is handling title and the loan.
const OFFER = process.env.EXPO_PUBLIC_OFFER || 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/ft-offer';
export const offer = <T,>(action: string, body: Record<string, unknown> = {}) => call<T>(action, body, OFFER, 60000);
export type Person = { company: string; person: string; phone: string; email: string };
export type Deal = { title?: Person | null; lender?: Person | null; inspector?: Person | null; insurance?: Person | null; appraisal?: string | null; needs?: string | null };
export type Note = { id: number; area: string; who: 'agent' | 'client' | 'daisy'; body: string; shared: boolean; at: string };
export type Offer = { id: string; kind?: 'offer' | 'agreement'; home: { id: string; address: string; city: string; state: string; price: number; phone?: string | null }; buyer: string; terms: Record<string, string | number>; rows: [string, string][]; status: 'draft' | 'buyer' | 'seller' | 'signed' | 'declined' | 'hold'; sha: string; on: string; state?: string; missing?: string[]; ask?: string | null; own?: boolean; opened?: boolean };
export type Shown = { url: string; name?: string; paper: { title: string; home: Offer['home'] & { zip?: string }; parts: { h: string; t: string }[]; signs: { who: string; name: string; mark: string | null; on: string }[] } | null };
export type Desk = { client: { id: string; first: string }; picks: (Offer['home'] & { why: string })[]; loans: string[]; signature: { name: string; mark: string | null } | null; deal: Deal; sample: boolean; offers: Offer[]; reach: Record<string, string | null>; calls: { id: string; who: string; status: string; on: string; said: string[] }[]; brand?: string; agreement?: string | null; notes?: Note[]; open?: string | null; page?: string; told?: boolean; steps?: { id: string; title: string; done: boolean; due: string | null }[]; listed?: { id: string; role: string; company: string; phone: string; areas: string | null; online: string | null }[]; heard?: string; say?: string };
export async function contract(auth: Record<string, unknown>): Promise<Desk | null> {
  const p = await Files.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true }); if (p.canceled) return null; const f = p.assets[0], blob = f.file || (await (await fetch(f.uri)).blob());
  const r = await offer<{ path: string; url: string }>('pro_file', { ...auth, type: 'application/pdf', size: f.size || blob.size }), u = await fetch(r.url, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: blob }).catch(() => null); if (!u?.ok) throw new Problem("That file didn't come through. Try it again.");
  return offer<Desk>('pro_file', { ...auth, done: r.path });
}
// Pick a file, send it straight to private storage, then have the server check it. Null means they changed their mind.
export async function add(token: string, kind: string, label?: string): Promise<Docs | null> {
  const p = await Files.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true }); if (p.canceled) return null;
  const f = p.assets[0], blob = f.file || (await (await fetch(f.uri)).blob()), type = f.mimeType || blob.type;
  const r = await call<{ id: string; url: string }>('doc_add', { token, kind, label, name: f.name, type, size: f.size || blob.size });
  const u = await fetch(r.url, { method: 'PUT', headers: { 'Content-Type': type }, body: blob }).catch(() => null); if (!u?.ok) throw new Problem("That file didn't come through. Try it again.");
  return call<Docs>('doc_done', { token, id: r.id });
}
// Your own photo, cropped square. Null means they changed their mind.
export const face = (pro_token: string) => shot<Board>('pro_photo', { pro_token });
export const mine = (token: string) => shot<Who>('photo', { token });
async function shot<T>(action: string, key: Record<string, string>): Promise<T | null> {
  const p = await Photos.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.6 }); if (p.canceled) return null;
  const blob = await (await fetch(p.assets[0].uri)).blob(), type = p.assets[0].mimeType || blob.type;
  const r = await call<{ id: string; url: string }>(action, { ...key, type, size: blob.size });
  const u = await fetch(r.url, { method: 'PUT', headers: { 'Content-Type': type }, body: blob }).catch(() => null); if (!u?.ok) throw new Problem("That photo didn't come through. Try it again.");
  return call<T>(action, { ...key, id: r.id });
}
// About how many minutes between two homes. The maps app has the exact drive.
export const route = (a: Home, b: Home) => { if (!a.lat || !b.lat || !a.lng || !b.lng) return null; const r = Math.PI / 180, x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2, m = 2 * 3958.8 * Math.asin(Math.sqrt(x)) * 1.3; return m < 0.05 ? 0 : Math.ceil(((m / (m > 12 ? 40 : 24)) * 60 + 3) / 5) * 5; };
export const mapsTo = (l: Home[]) => { const a = l.map((h) => encodeURIComponent(`${h.address}, ${h.city}, ${h.state} ${h.zip || ''}`.trim())); return `https://www.google.com/maps/dir/?api=1&destination=${a[a.length - 1]}${a.length > 1 ? `&waypoints=${a.slice(0, -1).join('%7C')}` : ''}`; };
export const facts = (h: Home) => [h.beds && `${h.beds} bed`, h.baths && `${h.baths} bath`, h.sqft && `${h.sqft.toLocaleString('en-US')} sq ft`].filter(Boolean).join(', ');
