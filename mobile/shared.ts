export const SITE = 'https://www.dpahelpcenter.com/';
export const API = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/starbucks-meeting';
export const C = { NAVY: '#021124', RED: '#D22630', GREY: '#4F5C78', LINE: '#CFD6E3' };
// Answers with the server's own words when something is wrong.
export async function ask(body: object) {
  const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const j = await r?.json().catch(() => null);
  if (!r?.ok) throw Object.assign(Error(j?.error && j.error !== 'No.' ? j.error : 'No connection right now. Please try again.'), { status: r?.status });
  return j;
}
