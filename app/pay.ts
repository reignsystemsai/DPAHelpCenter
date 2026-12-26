// The monthly payment. The same rules live in the database (schema-22, monthly), so the filter and the page always agree.
import type { Home } from './api';

export const DOWN = 3.5, YEARS = 30;
export const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
export const day = (d: string, y = false) => new Date(d.length === 10 ? d + 'T12:00:00Z' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(y ? { year: 'numeric' } : {}), timeZone: 'America/New_York' });
export const taxRate = (h: Home) => (h.state === 'FL' ? 0.018 : 0.012), coverRate = (h: Home) => (h.kind === 'Townhome' ? 0.006 : h.state === 'FL' ? 0.012 : 0.006);
export function monthly(h: Home, down: number, rate: number) {
  const loan = h.price * (1 - down / 100), r = rate / 1200, p = [
    ['Loan payment', (loan * r) / (1 - (1 + r) ** (-12 * YEARS))], ['Property taxes', (h.price * taxRate(h)) / 12], ['Home insurance', (h.price * coverRate(h)) / 12],
    ['Mortgage insurance', down < 20 ? (loan * 0.0075) / 12 : 0], ['HOA fee', h.hoa || 0]] as [string, number][];
  return { parts: p, total: p.reduce((a, x) => a + x[1], 0), loan };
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
