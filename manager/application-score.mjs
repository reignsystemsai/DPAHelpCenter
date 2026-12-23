// A first look at each application: estimated DTI and where it stands. Plain math, the same for everyone.
// It never reads age, race, sex, marital status, dependents, citizenship or military service.
export const DEFAULTS = { rate: 7.15, taxIns: 2 };
export const RULES = { prime: 43, close: 50, credit: 640, creditClose: 600 };
export const STEPS = ['Privacy', 'Borrower', 'Co-borrower', 'Address history', 'Employment and income', 'Assets and debts', 'Real estate owned', 'Loan and property', 'Declarations', 'Military service', 'Optional information', 'Review and submit'];
const num = v => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
const list = v => Array.isArray(v) ? v : [];
const usd = n => '$' + Math.round(n).toLocaleString('en-US');

// FHA-style estimate: 3.5% down when no loan amount is given, 1.75% upfront and 0.55% yearly mortgage insurance, 30 years.
export function housing({ price, loan }, { rate, taxIns } = DEFAULTS) {
  const base = loan || price * .965; if (!base) return 0;
  const r = rate / 1200, total = base * 1.0175, pi = r ? total * r / (1 - (1 + r) ** -360) : total / 360;
  return pi + base * .0055 / 12 + (price || base) * taxIns / 1200;
}

// app = the money lines from the application (null until unlocked). lead = what they told the readiness form.
export function score({ app, lead, submitted, unlocked = !!app }, settings = DEFAULTS) {
  const people = list(app?.people), check = [];
  const jobs = people.flatMap(p => list(p.jobs)), other = people.flatMap(p => list(p.otherIncome)), debts = people.flatMap(p => list(p.debts)), homes = people.flatMap(p => list(p.properties)).filter(h => h.disposition !== 'Sold');
  const earned = [...jobs, ...other].reduce((n, x) => n + num(x.monthly), 0), formIncome = num(lead?.income) / 12, income = earned || formIncome;
  const owed = debts.reduce((n, d) => n + num(d.payment), 0) + homes.reduce((n, h) => n + num(h.expenses), 0), hasDebts = debts.some(d => num(d.payment)) || homes.some(h => num(h.expenses));
  const price = num(app?.loan?.value) || num(lead?.price), loan = num(app?.loan?.amount), credit = num(lead?.credit), refi = app?.loan?.purpose === 'Refinance';
  const house = housing({ price, loan }, settings), front = income && house ? house / income * 100 : null, dti = income && house ? (house + owed) / income * 100 : null;
  const mismatch = earned && formIncome && (earned > formIncome * 1.6 || earned < formIncome * .6);

  if (!app) check.push(unlocked ? 'Opened the application but saved nothing yet' : 'Unlock to add the debts and income from the application');
  else {
    if (!hasDebts) check.push('No debts listed. Ask, or confirm on the credit report');
    if (!earned) check.push('No income on the application. Using the readiness form');
    if (mismatch) check.push(`Income doesn’t match: ${usd(earned)}/mo on the application, ${usd(formIncome)}/mo on the readiness form`);
    if (debts.some(d => num(d.balance) && !num(d.payment))) check.push('A debt has a balance but no monthly payment');
    if (jobs.some(j => j.selfEmployed)) check.push('Self-employed: needs 2 years of tax returns');
    if (homes.length) check.push('Owns other property. Confirm what stays and its payment');
    if (app.coBorrowerPending) check.push('Co-borrower hasn’t finished their part');
    if (loan && price && loan > price * 1.03) check.push('Loan amount is higher than the home price');
    if (refi) check.push('This is a refinance, not a purchase');
  }
  if (lead?.newer) check.push(lead.newer);
  if (!credit) check.push('No credit score yet');
  if (!price && !loan) check.push('No home price or loan amount');

  let label, tone;
  const solid = app && !lead?.newer && hasDebts && !mismatch && !app.coBorrowerPending && !refi;
  if (dti === null || !credit) [label, tone] = ['Not enough info', 'mute'];
  else if (dti <= RULES.prime && credit >= RULES.credit) [label, tone] = solid ? ['Prime candidate', 'good'] : ['Strong so far', 'good'];
  else if (dti <= RULES.close && credit >= RULES.creditClose) [label, tone] = ['Close', 'near'];
  else [label, tone] = ['Needs work', 'red'];

  const why = [];
  if (dti !== null) why.push(`DTI ${Math.round(dti)}%${hasDebts ? '' : ' before debts'}: ${dti <= RULES.prime ? 'at or under' : 'over'} ${RULES.prime}%`);
  if (credit) why.push(`Credit ${credit}: ${credit >= RULES.credit ? 'meets' : 'under'} ${RULES.credit}`);
  // What price would bring them to 43%, when the price is the problem.
  let fits = null;
  if (dti > RULES.prime && income && price) {
    const room = income * RULES.prime / 100 - owed, per = housing({ price: 1000, loan: loan ? 1000 * loan / price : 0 }, settings) / 1000;
    if (room > 0) { fits = Math.floor(room / per / 5000) * 5000; if (fits >= 50000) why.push(`Around ${usd(fits)} would bring them to ${RULES.prime}%`); else fits = null; }
  }
  if (!submitted) why.push(app && Number.isInteger(app.step) ? `Not submitted. Stopped at ${STEPS[app.step] || 'the start'}` : 'Not submitted yet');
  const rank = { 'Prime candidate': 0, 'Strong so far': 1, Close: 2, 'Not enough info': 3, 'Needs work': 4 }[label];
  return { label, tone, rank, dti, front, income, owed, hasDebts, house, price, loan, credit, why, check, fits, fromApp: !!earned };
}
