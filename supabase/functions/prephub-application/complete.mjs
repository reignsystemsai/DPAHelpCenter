// What a finished application needs. The form asks for the same things, so keep the two in step.
export const lastStep = 12;
export const creditPermission = {
  version: '2026-12-28',
  wording: 'I authorize The Down Payment Assistance Help Center LLC and the mortgage lenders it works with to pull my credit report for this home loan.',
};
export const declarationKeys = ['citizenship','occupy','priorOwnership','sellerRelationship','borrowedFunds','otherMortgage','otherCredit','cleanEnergyLien','cosigned','judgments','delinquency','lawsuit','deedInLieu','shortSale','foreclosure','bankruptcy'];
const filled = value => value !== undefined && value !== null && String(value).trim() !== '';
const complete = (rows, keys) => Array.isArray(rows) && rows.length > 0 && rows.every(row => keys.every(key => filled(row[key])));
const answered = (demographics, key) => demographics?.[key + 'Declined'] === true || (Array.isArray(demographics?.[key]) && demographics[key].length > 0);

export function missingFromPerson(person) {
  if (!person.noAssets && !complete(person.assets, ['type','value'])) return 'Add your accounts and savings, or check that you have none.';
  if (!person.noLiabilities && !complete(person.liabilities, ['type','payment'])) return 'Add your debts, or check that you have none.';
  if (!declarationKeys.every(key => filled(person.declarations?.[key]))) return 'Answer every question under Declarations.';
  if (!['ethnicity','race','sex'].every(key => answered(person.demographics, key))) return 'Answer the demographic questions, or choose not to provide them.';
  if (!person.creditPermission) return 'Credit permission is needed to submit.';
  return '';
}
export const missingFromLoan = loan => Number(loan?.amount) > 0 ? '' : 'Enter the loan amount you want.';

// We only do purchases of single-family homes, so the form never asks.
export function purchaseOnly(loan) {
  loan.purpose = 'Purchase';
  loan.units = '1';
}
// The server keeps the time and the exact words. Whatever the browser sends is only a yes or no.
export function recordPermission(person, previous, now = new Date().toISOString()) {
  if (!person.creditPermission) { delete person.creditPermission; return; }
  const kept = previous?.creditPermission;
  person.creditPermission = kept?.version === creditPermission.version && kept.acceptedAt ? kept : { ...creditPermission, acceptedAt: now };
}
