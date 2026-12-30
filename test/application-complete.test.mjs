import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missingFromPerson, missingFromLoan, purchaseOnly, recordPermission, declarationKeys, creditPermission, earlierCreditPermission } from '../supabase/functions/prephub-application/complete.mjs';
import { exportMismo } from '../supabase/functions/prephub-application/mismo.mjs';

const home = {street:'1 Main St',city:'Miami',state:'FL',postal:'33101'};
const full = () => ({ firstName:'Ada', lastName:'Test', email:'a@example.invalid', phone:'(305) 555-0100', birthDate:'1990-01-02', ssn:'900000001',
  maritalStatus:'Unmarried', dependents:'2', dependentAges:'4, 9', domesticRelationship:'No', mailingSame:'Yes',
  addresses:[{...home,type:'Current',basis:'Rent',months:'30',rent:'1500'}],
  employment:[{...home,kind:'Job',status:'Current',name:'Acme',position:'Clerk',phone:'3055550101',start:'2020-01-01',monthly:'4000',overtime:'200',related:'No'},
    {...home,kind:'Job',status:'Previous',name:'Old Co',position:'Clerk',phone:'3055550102',start:'2018-01-01',end:'2019-12-01'}],
  noAssets:true, noLiabilities:true, noProperties:true, creditPermission:true,
  declarations:Object.fromEntries(declarationKeys.map(key => [key, key === 'citizenship' ? 'USCitizen' : key === 'occupy' ? 'Yes' : 'No'])),
  demographics:{ ethnicityDeclined:true, raceDeclined:true, sex:['Female'] } });
const loan = () => ({value:'300000',amount:'290000',occupancy:'PrimaryResidence',city:'Miami',state:'FL',postal:'33101',purpose:'Purchase',units:'1'});

test('a finished person passes and each gap is named', () => {
  assert.equal(missingFromPerson(full()), '');
  const job = extra => ({employment:[{...full().employment[0],...extra}]});
  const says = extra => ({declarations:{...full().declarations,...extra}});
  for (const [change, words] of [[{phone:''},/phone/],[{dependentAges:'4'},/2 ages/],[{domesticRelationship:''},/property rights/],[{domesticRelationship:'Yes'},/type of relationship/],
    [{addresses:[{...home,type:'Current',basis:'Rent'}]},/rent/],[{mailingSame:''},/mailing/],[{mailingSame:'No'},/mailing street/],[job({street:''}),/employer street/],[job({related:''}),/who you work for/],
    [{noAssets:false},/accounts/],[{noLiabilities:false},/debts/],[{noProperties:false},/real estate/],[{declarations:{}},/citizenship/],[{declarations:{citizenship:'USCitizen'}},/Declarations/],[says({priorOwnership:''}),/Declarations/],[says({priorOwnership:'Yes'}),/property you owned/],[says({borrowedFunds:'Yes'}),/borrowing/],
    [says({bankruptcy:'Yes'}),/chapter/],[{demographics:{}},/demographic/],[{creditPermission:false},/credit permission/],
    [{assets:[{type:'GiftOfCash',institution:'Mom',value:'5'}]},/giving the gift/],[{liabilities:[{type:'Revolving',creditor:'Bank',payment:'5'}]},/balance/]])
    assert.match(missingFromPerson({...full(), ...change}), words);
  assert.equal(missingFromPerson({...full(), liabilities:[{type:'ChildSupport',creditor:'State',payment:'100',months:'60'}]}), '');
  assert.match(missingFromPerson({...full(), liabilities:[{type:'Alimony',creditor:'X',payment:'100'}]}), /months are left/);
  assert.equal(missingFromPerson({...full(), dependents:'0', dependentAges:'', maritalStatus:'Married', domesticRelationship:''}), '');
  // UWM only asks about other property when they will live in the home.
  assert.equal(missingFromPerson({...full(), declarations:{...full().declarations,occupy:'No',priorOwnership:''}}), '');
  assert.doesNotMatch(exportMismo({borrowers:[{...full(),declarations:{...full().declarations,occupy:'No',priorOwnership:'Yes',priorUse:'Investment'}}],loan:loan()}, 'T'), /HomeownerPastThreeYears|PriorPropertyUsage/);
  assert.equal(missingFromLoan(loan()), '');
  assert.match(missingFromLoan({...loan(),value:''}), /home price/);
  assert.match(missingFromLoan({...loan(),amount:'400000'}), /more than/);
});
test('the 3.4 file carries what UWM asks for, in the standard order', () => {
  const person = {...full(), mailingSame:'No', mailing:{street:'PO Box 5',city:'Miami',state:'FL',postal:'33102'}, domesticRelationship:'Yes', domesticType:'CivilUnion', domesticState:'NJ',
    assets:[{type:'GiftOfCash',institution:'Mom',value:'5000',giver:'Relative'},{type:'Stocks',institution:'Broker',value:'10'}],
    liabilities:[{type:'ChildSupport',creditor:'State',payment:'100',months:'60'},{type:'Revolving',creditor:'Bank',payment:'25',balance:'900'}],
    declarations:{...full().declarations,priorOwnership:'Yes',priorUse:'Investment',priorTitle:'Sole',borrowedFunds:'Yes',borrowedAmount:'700',bankruptcy:'Yes',chapters:['7','13']}};
  const xml = exportMismo({borrowers:[person],loan:loan()}, 'T');
  for (const part of ['<ContactPointTelephoneValue>3055550100</ContactPointTelephoneValue></CONTACT_POINT_TELEPHONE><CONTACT_POINT_DETAIL><ContactPointRoleType>Mobile<',
    '<DEPENDENTS><DEPENDENT><DependentAgeYearsCount>4<','<DomesticRelationshipIndicator>true</DomesticRelationshipIndicator><DomesticRelationshipStateCode>NJ</DomesticRelationshipStateCode><DomesticRelationshipType>CivilUnion</DomesticRelationshipType><MaritalStatusType>',
    '</ADDRESS><LANDLORD><LANDLORD_DETAIL><MonthlyRentAmount>1500</MonthlyRentAmount></LANDLORD_DETAIL></LANDLORD><RESIDENCE_DETAIL>','<AddressLineText>PO Box 5</AddressLineText><AddressType>Mailing<',
    '</LEGAL_ENTITY><ADDRESS>','<ContactPointTelephoneValue>3055550101<','<EmploymentClassificationType>Primary<','<SpecialBorrowerEmployerRelationshipIndicator>false<','<IncomeType>Overtime<',
    '<AssetType>GiftOfCash</AssetType><FundsSourceType>Relative<','<AssetType>Stock<','<ExpenseRemainingTermMonthsCount>60</ExpenseRemainingTermMonthsCount><ExpenseType>ChildSupport<','<HousingExpensePaymentAmount>1500</HousingExpensePaymentAmount><HousingExpenseTimingType>Present</HousingExpenseTimingType><HousingExpenseType>Rent</HousingExpenseType></HOUSING_EXPENSE></HOUSING_EXPENSES><TERMS_OF_LOAN>','<BankruptcyChapterType>ChapterThirteen<',
    '<PriorPropertyTitleType>Sole</PriorPropertyTitleType><PriorPropertyUsageType>Investment</PriorPropertyUsageType><PropertyProposedCleanEnergyLienIndicator>','<UndisclosedBorrowedFundsAmount>700</UndisclosedBorrowedFundsAmount><UndisclosedBorrowedFundsIndicator>true<',
    '<SalesContractAmount>300000<','<LienPriorityType>FirstLien</LienPriorityType><LoanPurposeType>Purchase<'])
    assert(xml.includes(part), part);
  assert.equal(xml.match(/<LIABILITY /g).length, 1);
  const order = ['<BANKRUPTCIES>','<BORROWER_DETAIL>','<CURRENT_INCOME>','<DECLARATION>','<DEPENDENTS>','<EMPLOYERS>','<GOVERNMENT_MONITORING>','<RESIDENCES>'].map(part => xml.indexOf(part));
  assert.deepEqual(order, [...order].sort((a,b) => a-b)); assert(order.every(at => at > 0));
  const deal = ['<ASSETS>','<COLLATERALS>','<EXPENSES>','<LIABILITIES>','<LOANS>','<PARTIES>','<RELATIONSHIPS>'].map(part => xml.indexOf(part));
  assert.deepEqual(deal, [...deal].sort((a,b) => a-b)); assert(deal.every(at => at > 0));
  const quiet = exportMismo({borrowers:[{...full(),maritalStatus:'Married',dependents:'0',dependentAges:'3'}],loan:{...loan(),purpose:'Refinance'}}, 'T');
  assert(!/DomesticRelationship|<DEPENDENTS>|SalesContract|BANKRUPTC(?!yInd)Y?IES/.test(quiet));
});
test('every loan is a purchase of a single-family home', () => {
  const loan = {purpose:'Refinance',units:'4'}; purchaseOnly(loan);
  assert.deepEqual(loan, {purpose:'Purchase',units:'1'});
});
test('credit permission keeps its first time and exact words', () => {
  const first = {creditPermission:{version:creditPermission.version}}; recordPermission(first, null, 'T1');
  assert.deepEqual(first.creditPermission, {...creditPermission, acceptedAt:'T1'});
  // A page opened before the wording changed, and a permission already given, keep the words that person saw.
  const older = {creditPermission:true}; recordPermission(older, null, 'T0');
  assert.deepEqual(older.creditPermission, {...earlierCreditPermission, acceptedAt:'T0'});
  const back = {creditPermission:{version:creditPermission.version}}; recordPermission(back, older, 'T4');
  assert.deepEqual(back.creditPermission, {...earlierCreditPermission, acceptedAt:'T0'});
  const again = {creditPermission:{acceptedAt:'forged'}}; recordPermission(again, first, 'T2');
  assert.equal(again.creditPermission.acceptedAt, 'T1');
  const forged = {creditPermission:{acceptedAt:'forged'}}; recordPermission(forged, null, 'T3');
  assert.equal(forged.creditPermission.acceptedAt, 'T3');
  const off = {creditPermission:false}; recordPermission(off, first); assert.equal('creditPermission' in off, false);
  const page = readFileSync('application/application.js','utf8'); assert(page.includes(creditPermission.wording)); assert(page.includes("{version:'"+creditPermission.version+"'}"));
});
test('an unfinished co-borrower stays out of the 3.4 file and a finished one goes in', () => {
  const count = xml => xml.match(/<PARTY /g).length;
  assert.equal(count(exportMismo({borrowers:[full(),{email:''}],loan:loan()}, 'T')), 1);
  const both = exportMismo({borrowers:[full(),{...full(),ssn:'900000002'}],loan:loan()}, 'T');
  assert.equal(count(both), 2);
  assert.match(both, /<HomeownerPastThreeYearsType>No</);
  assert.match(both, /<LoanPurposeType>Purchase</);
});
