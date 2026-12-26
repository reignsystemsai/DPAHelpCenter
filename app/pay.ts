// The monthly payment. The same rules live in the database (schema-22, monthly), so the filter and the page always agree.
import type { Home } from './api';

export const DOWN = 3.5, YEARS = 30;
export const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
export const day = (d: string, y = false) => new Date(d.length === 10 ? d + 'T12:00:00Z' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(y ? { year: 'numeric' } : {}), timeZone: 'America/New_York' });
export const taxRate = (h: Home) => (h.state === 'FL' ? 0.018 : 0.012), coverRate = (h: Home) => (h.kind === 'Townhome' ? 0.006 : h.state === 'FL' ? 0.012 : 0.006);
// What a buyer can change. Anything left alone is figured for them. va: military buyers, who pay no monthly mortgage insurance.
export type Mine = { years?: number; pmi?: boolean; va?: boolean; taxes?: number | null; cover?: number | null; hoa?: number | null };
export function monthly(h: Home, down: number, rate: number, m: Mine = {}) {
  const n = 12 * (m.years || YEARS), loan = h.price * (1 - down / 100), r = rate / 1200, pmi = down < 20 && !m.va ? (loan * 0.0075) / 12 : 0;
  const p = { loan: r ? (loan * r) / (1 - (1 + r) ** -n) : loan / n, taxes: m.taxes ?? (h.price * taxRate(h)) / 12, cover: m.cover ?? (h.price * coverRate(h)) / 12, pmi: m.pmi === false ? 0 : pmi, hoa: m.hoa ?? h.hoa ?? 0 };
  return { ...p, could: pmi, total: p.loan + p.taxes + p.cover + p.pmi + p.hoa, borrow: loan };
}
// Two common rules of thumb: 28% of income for the home and 36% with all debts is comfortable; 31% and 43% is about the most. A guide, never an approval.
export type Level = 'easy' | 'most';
export function afford(income: number, debts: number, rate: number, level: Level) {
  const [home, all] = level === 'easy' ? [0.28, 0.36] : [0.31, 0.43], pay = Math.max(0, Math.floor(Math.min((income / 12) * home, (income / 12) * all - debts) / 25) * 25), one = monthly({ price: 1e5, state: 'FL', kind: 'House', hoa: 0 } as Home, DOWN, rate).total / 1e5;
  return { pay, price: Math.round(pay / one / 1000) * 1000 };
}
export const listed = (h: Home) => (h.listed_on ? Math.max(0, Math.round((Date.now() - Date.parse(h.listed_on + 'T12:00:00Z')) / 864e5)) : null);
export const nextOpen = (h: Home) => h.opens?.find((o) => Date.parse(o.to) > Date.now());
export const when = (o: { from: string; to: string }) => { const f = (d: string, x: Intl.DateTimeFormatOptions) => new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', ...x }); return `${f(o.from, { weekday: 'short', month: 'short', day: 'numeric' })}, ${f(o.from, { hour: 'numeric', minute: '2-digit' })} to ${f(o.to, { hour: 'numeric', minute: '2-digit' })}`.replace(/:00/g, ''); };
// Miles stretched for real streets, and an everyday driving pace. No traffic, and the page says so.
export function drive(a: { lat: number | null; lng: number | null }, b: { lat: number; lng: number }) {
  if (a.lat === null || a.lng === null) return null; const rad = (d: number) => (d * Math.PI) / 180, x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  const mi = 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(x))) * 1.3; return { mi, min: Math.max(5, Math.ceil(((mi / (mi > 12 ? 40 : 24)) * 60 + 3) / 5) * 5) };
}
export const flood = (z?: string | null): [string, string] => (!z ? ['Not on file', 'Ask your insurance company to check this address.'] : /^(A|V)/.test(z) ? [`High risk, Zone ${z}`, 'Lenders usually require flood insurance here. Get a quote before you make an offer.'] : z === 'X500' ? ['Moderate risk, Zone X', 'Flood insurance is usually optional here, but worth a quote.'] : z === 'X' ? ['Lower risk, Zone X', 'Flood insurance is usually optional here, but worth a quote.'] : [`Zone ${z}`, 'Ask your insurance company what this zone means for you.']);
