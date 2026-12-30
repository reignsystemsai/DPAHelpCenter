// What a finished application needs, matched to UWM's 1003 so the 3.4 file imports without gaps.
// The form on the website loads this same file, so the form and the server always ask for the same things.
export const lastStep = 12;
export const creditPermission = {
  version: '2026-12-29',
  wording: 'Yes, I want my credit pulled to see what programs I qualify for.',
};
// The words before Dec 29. Pages already open send a plain yes, and that yes is to these.
export const earlierCreditPermission = {
  version: '2026-12-28',
  wording: 'I authorize The Down Payment Assistance Help Center LLC and the mortgage lenders it works with to pull my credit report for this home loan.',
};
export const declarationKeys = ['citizenship','occupy','priorOwnership','sellerRelationship','borrowedFunds','otherMortgage','otherCredit','cleanEnergyLien','cosigned','judgments','delinquency','lawsuit','deedInLieu','shortSale','foreclosure','bankruptcy','counseling'];
const has = value => value !== undefined && value !== null && String(value).trim() !== '';
const rows = value => Array.isArray(value) ? value : [];
const lacks = (record, fields) => fields.find(([key]) => !has(record?.[key]))?.[1];
const place = what => [['street',what+' street address'],['city',what+' city'],['state',what+' state'],['postal',what+' ZIP code']];
const answered = (demographics, key) => demographics?.[key + 'Declined'] === true || rows(demographics?.[key]).length > 0;
export const ages = value => String(value ?? '').split(/[^0-9]+/).filter(Boolean).map(Number);
export const worksAt = entry => !['School','NotWorking'].includes(entry.kind);
export const isSupport = entry => ['Alimony','ChildSupport'].includes(entry.type);
export const isGift = entry => entry.type === 'GiftOfCash';

// Returns every gap as [step, what to say], in the order the form asks.
export function personGaps(person, contactStep = 1) {
  const gaps = [], add = (step, say) => { if (say) gaps.push([step, say]); }, need = (step, what) => { if (what) add(step, 'Add ' + what + '.'); };
  need(contactStep, lacks(person, [['firstName','the legal first name'],['lastName','the legal last name'],['email','the email'],['phone','the phone number'],['birthDate','the date of birth'],['maritalStatus','the marital status'],['dependents','the number of dependents, or 0']]));
  if (!has(person.declarations?.citizenship)) add(contactStep, 'Add your citizenship or residency.');
  const count = Number(person.dependents) || 0;
  if (count > 0 && ages(person.dependentAges).length !== count) add(contactStep, count === 1 ? 'Add the age of your dependent.' : 'Add all ' + count + ' ages, with a comma between them.');
  if (person.maritalStatus === 'Unmarried') {
    if (!has(person.domesticRelationship)) add(contactStep, 'Answer the question about property rights.');
    else if (person.domesticRelationship === 'Yes') need(contactStep, lacks(person, [['domesticType','the type of relationship'],['domesticState','the state for the relationship']]));
  }
  for (const entry of rows(person.addresses).filter(row => row.type !== 'Mailing')) {
    need(3, lacks(entry, [...place('the'),['basis','whether you own or rent']]) || (entry.type === 'Current' && entry.basis === 'Rent' && !has(entry.rent) && 'your monthly rent'));
  }
  if (!has(person.mailingSame)) add(3, 'Tell us if your mailing address is the same.');
  else if (person.mailingSame === 'No') need(3, lacks(person.mailing, place('the mailing')));
  for (const entry of rows(person.employment)) {
    if (worksAt(entry)) {
      need(4, lacks(entry, [['name','the employer name'],['position','the position']]));
      if (entry.kind !== 'Military') need(4, lacks(entry, [...place('the employer'),['phone','the employer phone']]));
      if (entry.status !== 'Previous') {
        need(4, lacks(entry, [['monthly','the monthly income before taxes']]));
        if (entry.kind !== 'Military' && !has(entry.related)) add(4, 'Answer who you work for under your current job.');
      }
    }
    need(4, lacks(entry, [['start','the start date'], ...(entry.status === 'Previous' ? [['end','the end date']] : [])]));
  }
  for (const entry of rows(person.otherIncome)) need(4, lacks(entry, [['type','the other income source'],['monthly','the other income amount']]));
  if (!rows(person.assets).length) { if (!person.noAssets) add(5, 'Add your accounts and savings, or check that you have none.'); }
  else for (const entry of person.assets) need(5, lacks(entry, [['type','the asset type'],['institution','the bank or who it is from'],['value','the asset amount'], ...(isGift(entry) ? [['giver','who is giving the gift']] : [])]));
  if (!rows(person.liabilities).length) { if (!person.noLiabilities) add(5, 'Add your debts, or check that you have none.'); }
  else for (const entry of person.liabilities) need(5, lacks(entry, [['type','the debt type'],['creditor','who you pay'],['payment','the monthly payment'], ...(isSupport(entry) ? [['months','how many months are left to pay']] : [['balance','the balance you owe']])]));
  if (!rows(person.properties).length) { if (!person.noProperties) add(6, 'Add the real estate you own, or check that you have none.'); }
  else for (const entry of person.properties) need(6, lacks(entry, [...place('the property'),['value','the property value'],['occupancy','the property use'],['disposition','the plan for the property']]));
  const says = person.declarations || {};
  // UWM asks about other property only when they will live in the home. Citizenship is with their personal details.
  const lives = says.occupy !== 'No';
  if (!declarationKeys.every(key => key === 'citizenship' || (key === 'priorOwnership' && !lives) || has(says[key]))) add(8, 'Answer every question under Declarations.');
  if (lives && says.priorOwnership === 'Yes') need(8, lacks(says, [['priorUse','the type of property you owned'],['priorTitle','how you held title']]));
  if (says.borrowedFunds === 'Yes') need(8, lacks(says, [['borrowedAmount','the amount you are borrowing']]));
  if (says.bankruptcy === 'Yes' && !rows(says.chapters).length) add(8, 'Check the bankruptcy chapter.');
  if (!['ethnicity','race','sex'].every(key => answered(person.demographics, key))) add(10, 'Answer the demographic questions, or choose not to provide them.');
  if (!person.creditPermission) add(11, 'Check the box to give credit permission.');
  return gaps;
}
export function loanGaps(loan) {
  if (!(Number(loan?.value) > 0)) return [[7, 'Enter the home price.']];
  if (!(Number(loan?.amount) > 0)) return [[7, 'Enter the loan amount you want.']];
  if (Number(loan.amount) > Number(loan.value)) return [[7, 'The loan amount can’t be more than the home price.']];
  const what = lacks(loan, [['occupancy','how you will use the home'],['city','the city'],['state','the state'],['postal','the ZIP code']]);
  return what ? [[7, 'Add ' + what + '.']] : [];
}
export const missingFromPerson = person => personGaps(person)[0]?.[1] || '';
export const missingFromLoan = loan => loanGaps(loan)[0]?.[1] || '';

// We only do purchases of single-family homes, so the form never asks.
export function purchaseOnly(loan) {
  loan.purpose = 'Purchase';
  loan.units = '1';
}
// The server keeps the time and the exact words they saw. The browser sends only a yes and which wording was on the page.
// Once given, a permission keeps its own words and time, even after the wording changes.
export function recordPermission(person, previous, now = new Date().toISOString()) {
  if (!person.creditPermission) { delete person.creditPermission; return; }
  const kept = previous?.creditPermission;
  const words = person.creditPermission.version === creditPermission.version ? creditPermission : earlierCreditPermission;
  person.creditPermission = kept?.acceptedAt && kept.wording ? kept : { ...words, acceptedAt: now };
}
