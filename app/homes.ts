// Made-up homes, realtors and showings. They stand in until the MLS feed is on; ft-homes answers the same shapes.
export type Home = { id: string; price: number; beds: number; baths: number; sqft: number; address: string; city: string; zip: string; x: number; y: number; look: number };
export const HOMES: Home[] = [
  { id: 'S1', price: 385000, beds: 3, baths: 2, sqft: 1480, address: '120 Sample St', city: 'Miami', zip: '33129', x: 24, y: 58, look: 0 },
  { id: 'S2', price: 349000, beds: 2, baths: 2, sqft: 1120, address: '48 Example Ave', city: 'Hialeah', zip: '33010', x: 166, y: 98, look: 1 },
  { id: 'S3', price: 410000, beds: 3, baths: 2.5, sqft: 1610, address: '77 Sample Ct', city: 'Miami', zip: '33125', x: 70, y: 188, look: 2 },
  { id: 'S4', price: 299000, beds: 2, baths: 1, sqft: 940, address: '9 Preview Rd', city: 'Homestead', zip: '33030', x: 206, y: 178, look: 1 },
  { id: 'S5', price: 465000, beds: 4, baths: 3, sqft: 2050, address: '310 Example Blvd', city: 'Miami Gardens', zip: '33056', x: 196, y: 16, look: 0 },
];
export const REALTORS = [{ first: 'Andre', name: 'Andre Sample', area: 'Miami and Hialeah' }, { first: 'Dana', name: 'Dana Sample', area: 'Miami and Homestead' }];
export function slots() { // the next Saturday and Sunday
  const d = new Date(), sat = new Date(d.getFullYear(), d.getMonth(), d.getDate() + ((6 - d.getDay() + 7) % 7 || 7)), sun = new Date(sat.getFullYear(), sat.getMonth(), sat.getDate() + 1), f = (x: Date) => x.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  return [`${f(sat)}, 11:00 AM`, `${f(sat)}, 1:00 PM`, `${f(sun)}, 12:00 PM`, `${f(sun)}, 3:00 PM`];
}
