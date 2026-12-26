// The DPA check: the same questions, score and PrepHub intake as fthomebuyers.com.
const DB = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/', KEY = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
export const DPA = 'https://www.dpahelpcenter.com';
export const CONSENT = 'Yes, call and text me with updates about my readiness and application status';
export const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
export const help = (price: number) => Math.min(35000, Math.max(10000, price * 0.05)); // 5% of the loan, $10,000 to $35,000

export type Lead = { price: number; first: string; city: string; zip: string; credit: number; income: number; job: string; taxes: number[] | null; fn: string; ln: string; ph: string; em: string; ok: boolean };
export const blank: Lead = { price: 350000, first: '', city: '', zip: '', credit: 640, income: 75000, job: '', taxes: null, fn: '', ln: '', ph: '', em: '', ok: false };
export const JOBS: [string, string, boolean][] = [
  ['employed_2_years', 'Same job for two years', true], ['switched_jobs_2_years', 'Switched jobs, but worked two years', true],
  ['recent_college_graduate', 'Just graduated college', true], ['in_and_out_of_work', 'In and out of work', false],
];
// The two years a lender needs are the last two that were due on April 15.
export function taxYears(now = new Date()) {
  const y = now.getFullYear(), late = now.getMonth() > 3 || (now.getMonth() === 3 && now.getDate() > 15), last = y - (late ? 1 : 2);
  return { offered: [last - 1, last, last + 1], needed: [last, last - 1], early: y > last + 1 };
}
export function parts(l: Lead) {
  const { offered, needed, early } = taxYears(), t = l.taxes || [];
  return { credit: l.credit >= 640, income: l.income >= 70000, job: !!JOBS.find((j) => j[0] === l.job)?.[2], taxes: needed.every((y) => t.includes(y)) || (early && offered.slice(1).every((y) => t.includes(y))) };
}
export const score = (l: Lead) => 25 * Object.values(parts(l)).filter(Boolean).length;
export const phone10 = (p: string) => p.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

export async function send(l: Lead, id: string) {
  if (/[?&]demo/.test(globalThis.location?.search || '')) return; // the phone preview on the website never creates a lead
  const p = parts(l), s = score(l), now = new Date().toISOString(), repeat = l.first === 'no', yn = (b: boolean) => (b ? 'Yes' : 'No');
  const gaps = [['credit', p.credit], ['dti', p.income], ['job', p.job], ['taxes', p.taxes]].filter((g) => !g[1]).map((g) => g[0] as string);
  const lead_id = repeat ? id.replace('DPA-', 'DPA-REPEAT-') : id;
  const body = {
    lead_id, item_name: `${l.fn} ${l.ln}`, source: 'FT Homebuyers app', site: 'FT Homebuyers iPhone app', utm_source: 'ft_homebuyers_app', landing_path: '/app', referrer: 'direct', created_at: now, last_updated_at: now,
    submission_stage: 'FT Homebuyers DPA check', submit_type: repeat ? 'repeat_buyer_capture' : 'final_submit', first_home: l.first, state: 'FL', city: l.city.trim(), zip: l.zip.trim(), home_price: l.price, estimated_dpa: Math.round(help(l.price)),
    first_name: l.fn.trim(), last_name: l.ln.trim(), email: l.em.trim(), phone: phone10(l.ph),
    voice_consent: { requested: false, disclosure_version: '2026-12-01', capture_method: 'optional_web_checkbox' }, marketing_email_consent: { opted_in: false, version: '2026-12-02', capture_method: 'optional_web_checkbox' },
    sms_consent: { opted_in: l.ok, disclosure_version: '2026-12-01', disclosure_text: CONSENT, source_url: 'FT Homebuyers iPhone app', client_submitted_at: now },
    readiness_score: s, credit_score: l.credit, household_income: l.income, employment_history: l.job, tax_return_history: !l.taxes?.length ? 'not_filed_recently' : p.taxes ? 'filed_2_years' : 'filed_1_year', tax_years_asked: taxYears().offered, tax_years_filed: l.taxes || [],
    credit_answered: 'Yes', income_answered: 'Yes', employment_answered: 'Yes', taxes_answered: 'Yes', credit_640_plus: yn(p.credit), income_70k_plus: yn(p.income), job_history_2yrs: yn(p.job), tax_returns_2yrs: yn(p.taxes),
    route: gaps.length ? gaps.map((g) => g + '_review').join('|') : 'qualified_begin_application', results_url: gaps.length ? `${DPA}/prephub?${gaps.map((g) => g + '=1').join('&')}&score=${s}&lead=${encodeURIComponent(lead_id)}` : DPA,
    final_submitted: 'Yes', final_submitted_at: now, application_terms: { version: '2026-12-23', accepted_at: now, text: 'By tapping Get my readiness score, you agree to our Terms and Privacy Policy.' }, form_version: 'ft-homebuyers-app-1.0.0',
  };
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 25000);
  const r = await fetch(DB + 'prephub-intake', { method: repeat ? 'PUT' : 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY }, body: JSON.stringify(body) }).catch(() => null).finally(() => clearTimeout(t));
  if (!r) throw Error("We couldn't connect. Check your signal and try again.");
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok !== true) throw Error(j.error || "We couldn't save that. Your answers are still here, so please try again.");
}
