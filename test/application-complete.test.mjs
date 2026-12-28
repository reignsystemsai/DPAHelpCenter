import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missingFromPerson, missingFromLoan, purchaseOnly, recordPermission, declarationKeys, creditPermission } from '../supabase/functions/prephub-application/complete.mjs';
import { exportMismo } from '../supabase/functions/prephub-application/mismo.mjs';

const full = () => ({ firstName:'Ada', lastName:'Test', ssn:'900000001', noAssets:true, noLiabilities:true, creditPermission:true,
  declarations:Object.fromEntries(declarationKeys.map(key => [key, key === 'citizenship' ? 'USCitizen' : 'No'])),
  demographics:{ ethnicityDeclined:true, raceDeclined:true, sex:['Female'] } });

test('a finished person passes and each gap is named', () => {
  assert.equal(missingFromPerson(full()), '');
  for (const [change, words] of [[{noAssets:false},/accounts/],[{noLiabilities:false},/debts/],[{declarations:{}},/Declarations/],[{demographics:{}},/demographic/],[{creditPermission:false},/Credit permission/]])
    assert.match(missingFromPerson({...full(), ...change}), words);
  assert.match(missingFromPerson({...full(), noAssets:false, assets:[{type:'CheckingAccount'}]}), /accounts/);
  assert.equal(missingFromPerson({...full(), noAssets:false, assets:[{type:'CheckingAccount',value:'0'}]}), '');
  assert.match(missingFromLoan({}), /loan amount/);
});
test('every loan is a purchase of a single-family home', () => {
  const loan = {purpose:'Refinance',units:'4'}; purchaseOnly(loan);
  assert.deepEqual(loan, {purpose:'Purchase',units:'1'});
});
test('credit permission keeps its first time and exact words', () => {
  const first = {creditPermission:true}; recordPermission(first, null, 'T1');
  assert.deepEqual(first.creditPermission, {...creditPermission, acceptedAt:'T1'});
  const again = {creditPermission:{acceptedAt:'forged'}}; recordPermission(again, first, 'T2');
  assert.equal(again.creditPermission.acceptedAt, 'T1');
  const forged = {creditPermission:{acceptedAt:'forged'}}; recordPermission(forged, null, 'T3');
  assert.equal(forged.creditPermission.acceptedAt, 'T3');
  const off = {creditPermission:false}; recordPermission(off, first); assert.equal('creditPermission' in off, false);
  assert(readFileSync('application/application.js','utf8').includes(creditPermission.wording));
});
test('an unfinished co-borrower stays out of the 3.4 file and a finished one goes in', () => {
  const count = xml => xml.match(/<PARTY /g).length;
  const loan = {amount:'300000',purpose:'Purchase',units:'1'};
  assert.equal(count(exportMismo({borrowers:[full(),{email:''}],loan}, 'T')), 1);
  const both = exportMismo({borrowers:[full(),{...full(),ssn:'900000002'}],loan}, 'T');
  assert.equal(count(both), 2);
  assert.match(both, /<HomeownerPastThreeYearsType>No</);
  assert.match(both, /<LoanPurposeType>Purchase</);
});
