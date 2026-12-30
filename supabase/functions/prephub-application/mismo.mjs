import { ages, isSupport } from './complete.mjs';

const namespace = 'http://www.mismo.org/residential/2009/schemas';
const ulad = 'http://www.datamodelextension.org/Schema/ULAD';
const xlink = 'http://www.w3.org/1999/xlink';
const escape = value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
  .replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[character]));
const tag = (name, content, attributes = '') => '<'+name+attributes+'>'+content+'</'+name+'>';
const group = (name, content) => content ? tag(name,content) : '';
const element = (name, value) => value === undefined || value === null || value === '' ? '' : tag(name,escape(value));
const select = (record, names) => names.map(([key,name]) => element(name,record?.[key])).join('');
const bool = value => value === 'Yes' ? true : value === 'No' ? false : undefined;
const seq = (number,label) => ' SequenceNumber="'+number+'" xlink:label="'+label+'"';
const list = (value) => Array.isArray(value) ? value : [];
const addressFields = [['street','AddressLineText'],['unit','AddressUnitIdentifier'],['city','CityName'],['postal','PostalCode'],['state','StateCode']];
const address = row => group('ADDRESS',select(row,addressFields));
// Where people live, work and get mail also carries the country, and mail is marked as mail.
const fullAddress = (row,type) => row?.street ? tag('ADDRESS',element('AddressLineText',row.street)+element('AddressType',type)+element('AddressUnitIdentifier',row.unit)
  +element('CityName',row.city)+element('CountryCode','US')+element('PostalCode',row.postal)+element('StateCode',row.state)) : '';
const phonePoint = (number,type) => group('CONTACT_POINT',group('CONTACT_POINT_TELEPHONE',element('ContactPointTelephoneValue',String(number||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'')))
  +(number && type ? group('CONTACT_POINT_DETAIL',element('ContactPointRoleType',type)) : ''));
const chapterNames = {7:'ChapterSeven',11:'ChapterEleven',12:'ChapterTwelve',13:'ChapterThirteen'};

const declarations = [
  ['bankruptcy','BankruptcyIndicator'],['judgments','OutstandingJudgmentsIndicator'],
  ['lawsuit','PartyToLawsuitIndicator'],['delinquency','PresentlyDelinquentIndicator'],
  ['deedInLieu','PriorPropertyDeedInLieuConveyedIndicator'],['foreclosure','PriorPropertyForeclosureCompletedIndicator'],
  ['shortSale','PriorPropertyShortSaleCompletedIndicator'],['cleanEnergyLien','PropertyProposedCleanEnergyLienIndicator'],
  ['borrowedFunds','UndisclosedBorrowedFundsIndicator'],['cosigned','UndisclosedComakerOfNoteIndicator'],
  ['otherCredit','UndisclosedCreditApplicationIndicator'],['otherMortgage','UndisclosedMortgageApplicationIndicator'],
];

function demographic(person) {
  const d = person.demographics || {};
  const ethnicity = list(d.ethnicity);
  const race = list(d.race);
  const detail = [
    element('HMDAEthnicityRefusalIndicator',d.ethnicityDeclined || ''),
    element('HMDAGenderRefusalIndicator',d.sexDeclined || ''),
    element('HMDARaceRefusalIndicator',d.raceDeclined || ''),
    tag('EXTENSION',tag('OTHER',tag('ULAD:GOVERNMENT_MONITORING_DETAIL_EXTENSION',
      element('ULAD:ApplicationTakenMethodType','Internet') + (d.sexDeclined?'':list(d.sex).map(code => element('ULAD:HMDAGenderType',code)).join(''))))),
  ].join('');
  const origins = d.ethnicityDeclined ? [] : list(d.ethnicityOrigin);
  const ethnicityOrigins = origins.map(code => tag('HMDA_ETHNICITY_ORIGIN',
    element('HMDAEthnicityOriginType',code)+element('HMDAEthnicityOriginTypeOtherDescription',code==='Other'?d.ethnicityOther:''))).join('');
  const races = d.raceDeclined ? '' : race.map(code => {
    const raceDesignations = code==='Asian' ? list(d.asianDesignation) : code==='NativeHawaiianOrOtherPacificIslander' ? list(d.pacificDesignation) : [];
    const designations = raceDesignations.map(type=>tag('HMDA_RACE_DESIGNATION',tag('EXTENSION',tag('OTHER',tag('ULAD:HMDA_RACE_DESIGNATION_EXTENSION',
      element('ULAD:HMDARaceDesignationOtherAsianDescription',type==='OtherAsian'?d.asianOther:'')
      + element('ULAD:HMDARaceDesignationOtherPacificIslanderDescription',type==='OtherPacificIslander'?d.pacificOther:'')
      + element('ULAD:HMDARaceDesignationType',type)))))).join('');
    return tag('HMDA_RACE',group('HMDA_RACE_DESIGNATIONS',designations)+tag('HMDA_RACE_DETAIL',
      element('HMDARaceType',code)+element('HMDAAmericanIndianTribeName',code==='AmericanIndianOrAlaskaNative'?d.tribe:'')));
  }).join('');
  const ethnicities = d.ethnicityDeclined ? '' : ethnicity.map(code => tag('ULAD:HMDA_ETHNICITY',element('ULAD:HMDAEthnicityType',code))).join('');
  return tag('GOVERNMENT_MONITORING',tag('GOVERNMENT_MONITORING_DETAIL', detail)
    + group('HMDA_ETHNICITY_ORIGINS',ethnicityOrigins) + group('HMDA_RACES',races)
    + group('EXTENSION',group('OTHER',group('ULAD:GOVERNMENT_MONITORING_EXTENSION',group('ULAD:HMDA_ETHNICITIES',ethnicities)))));
}

export function exportMismo(draft, createdAt) {
  const assets = [];
  const liabilities = [];
  const expenses = [];
  const relationships = [];
  let incomeCount = 0;
  let employerCount = 0;
  function relate(from,to,arcrole) {
    relationships.push('<RELATIONSHIP SequenceNumber="'+(relationships.length+1)+'" xlink:from="'+from
      +'" xlink:to="'+to+'" xlink:arcrole="urn:fdc:mismo.org:2009:residential/'+arcrole+'"/>');
  }
  // Lenders turn away a file with a borrower who has no Social Security number.
  // A co-borrower is added as soon as they finish their part.
  const parties = draft.borrowers.filter((person,index) => !index || person.ssn).map((person,index) => {
    const borrower = 'BORROWER_'+(index+1);
    for (const entry of list(person.assets)) {
      const count = assets.length+1;
      const name = 'ASSET_'+count;
      assets.push(tag('ASSET',tag('ASSET_DETAIL',element('AssetCashOrMarketValueAmount',entry.value)+element('AssetType',entry.type==='Stocks'?'Stock':entry.type)
        +(entry.type==='GiftOfCash'?element('FundsSourceType',entry.giver):''))
        + group('ASSET_HOLDER',group('NAME',element('FullName',entry.institution))), seq(count,name)));
      relate(name,borrower,'ASSET_IsAssociatedWith_ROLE');
    }
    for (const entry of list(person.properties)) {
      const count = assets.length+1;
      const name = 'ASSET_'+count;
      assets.push(tag('ASSET',tag('OWNED_PROPERTY',
        group('OWNED_PROPERTY_DETAIL',select(entry,[['disposition','OwnedPropertyDispositionStatusType'],['balance','OwnedPropertyLienUPBAmount'],['expenses','OwnedPropertyMaintenanceExpenseAmount'],['rent','OwnedPropertyRentalIncomeGrossAmount']]))
        + tag('PROPERTY', address(entry)+group('PROPERTY_DETAIL',select(entry,[['value','PropertyEstimatedValueAmount'],['occupancy','PropertyUsageType']])))),seq(count,name)));
      relate(name,borrower,'ASSET_IsAssociatedWith_ROLE');
    }
    for (const entry of list(person.liabilities)) {
      // Alimony and child support go in as expenses, not as loans.
      if (isSupport(entry)) {
        const name = 'EXPENSE_'+(expenses.length+1);
        expenses.push(tag('EXPENSE',element('ExpenseMonthlyPaymentAmount',entry.payment)+element('ExpenseRemainingTermMonthsCount',entry.months)+element('ExpenseType',entry.type),seq(expenses.length+1,name)));
        relate(name,borrower,'EXPENSE_IsAssociatedWith_ROLE');
        continue;
      }
      const count = liabilities.length+1;
      const name = 'LIABILITY_'+count;
      liabilities.push(tag('LIABILITY',tag('LIABILITY_DETAIL',select(entry,[['payment','LiabilityMonthlyPaymentAmount'],['type','LiabilityType'],['balance','LiabilityUnpaidBalanceAmount']]))
        + group('LIABILITY_HOLDER',group('NAME',element('FullName',entry.creditor))),seq(count,name)));
      relate(name,borrower,'LIABILITY_IsAssociatedWith_ROLE');
    }
    const earnings = [];
    function incomeItem(type, monthly, job) {
      if (monthly === undefined || monthly === '') return;
      const label = 'CURRENT_INCOME_ITEM_'+ ++incomeCount;
      earnings.push(tag('CURRENT_INCOME_ITEM',tag('CURRENT_INCOME_ITEM_DETAIL',
        element('CurrentIncomeMonthlyTotalAmount',monthly)+element('EmploymentIncomeIndicator',!!job)+element('IncomeType',type)),seq(earnings.length+1,label)));
      if (job) relate(label,job,'CURRENT_INCOME_ITEM_IsAssociatedWith_EMPLOYER');
    }
    let primary = false;
    const employers = list(person.employment).filter(job => !['School','NotWorking'].includes(job.kind)).map((job,i) => {
      const label = 'EMPLOYER_'+ ++employerCount;
      const now = job.status === 'Current';
      if (now) for (const [type,key] of [['Base','monthly'],['Overtime','overtime'],['Bonus','bonus'],['Commissions','commission'],['Other','tips']]) incomeItem(type,job[key],label);
      const rank = now ? (primary ? 'Secondary' : 'Primary') : undefined;
      if (now) primary = true;
      return tag('EMPLOYER',group('LEGAL_ENTITY',group('CONTACTS',group('CONTACT',group('CONTACT_POINTS',phonePoint(job.phone))))+group('LEGAL_ENTITY_DETAIL',element('FullName',job.name)))
        + fullAddress(job)
        + tag('EMPLOYMENT',element('EmploymentBorrowerSelfEmployedIndicator',bool(job.selfEmployed))+element('EmploymentClassificationType',rank)
          + select(job,[['end','EmploymentEndDate'],['monthly','EmploymentMonthlyIncomeAmount'],['position','EmploymentPositionDescription'],['start','EmploymentStartDate'],['status','EmploymentStatusType']])
          + element('SpecialBorrowerEmployerRelationshipIndicator',now?bool(job.related):undefined)),seq(i+1,label));
    }).join('');
    for (const income of list(person.otherIncome)) incomeItem(income.type,income.monthly);
    const contact = group('CONTACT_POINTS',
      group('CONTACT_POINT',group('CONTACT_POINT_EMAIL',element('ContactPointEmailValue',person.email)))
      + phonePoint(person.phone,'Mobile'));
    const individual = tag('INDIVIDUAL',contact + tag('NAME',select(person,[['firstName','FirstName'],['lastName','LastName'],['middleName','MiddleName'],['suffix','SuffixName']])));
    const d = person.declarations || {};
    const detail = [
      element('BankruptcyIndicator',bool(d.bankruptcy)),
      element('CitizenshipResidencyType',d.citizenship),
      element('HomeownerPastThreeYearsType',d.occupy !== 'No' && ['Yes','No'].includes(d.priorOwnership) ? d.priorOwnership : undefined),
      element('IntentToOccupyType',d.occupy === 'Yes' ? 'Yes' : d.occupy === 'No' ? 'No' : undefined),
      ...declarations.slice(1).map(([key,name])=>(name==='PropertyProposedCleanEnergyLienIndicator' && d.occupy!=='No' && d.priorOwnership==='Yes'
          ? element('PriorPropertyTitleType',d.priorTitle)+element('PriorPropertyUsageType',d.priorUse) : '')
        + (name==='UndisclosedBorrowedFundsIndicator' && d.borrowedFunds==='Yes' ? element('UndisclosedBorrowedFundsAmount',d.borrowedAmount) : '')
        + element(name,bool(d[key]))),
      group('EXTENSION',group('OTHER',group('ULAD:DECLARATION_DETAIL_EXTENSION',element('ULAD:SpecialBorrowerSellerRelationshipIndicator',bool(d.sellerRelationship))))),
    ].join('');
    const residences = list(person.addresses).map(row=>tag('RESIDENCE',fullAddress(row)
      + (row.basis==='Rent' ? group('LANDLORD',group('LANDLORD_DETAIL',element('MonthlyRentAmount',row.rent))) : '')
      + group('RESIDENCE_DETAIL',select(row,[['basis','BorrowerResidencyBasisType'],['months','BorrowerResidencyDurationMonthsCount'],['type','BorrowerResidencyType']])))).join('');
    const single = person.maritalStatus === 'Unmarried', partner = single && person.domesticRelationship === 'Yes';
    const chapters = d.bankruptcy === 'Yes' ? list(d.chapters).map(chapter=>tag('BANKRUPTCY',tag('BANKRUPTCY_DETAIL',element('BankruptcyChapterType',chapterNames[chapter])))).join('') : '';
    const borrowerContent = group('BANKRUPTCIES',chapters)
      + group('BORROWER_DETAIL',select(person,[['birthDate','BorrowerBirthDate'],['dependents','DependentCount']])
      + (single ? element('DomesticRelationshipIndicator',bool(person.domesticRelationship)) : '')
      + (partner ? element('DomesticRelationshipStateCode',person.domesticState)+element('DomesticRelationshipType',person.domesticType) : '')
      + element('MaritalStatusType',person.maritalStatus)
      + element('SelfDeclaredMilitaryServiceIndicator',bool(person.militaryServed)))
      + group('CURRENT_INCOME',group('CURRENT_INCOME_ITEMS',earnings.join('')))
      + group('DECLARATION',group('DECLARATION_DETAIL',detail))
      + group('DEPENDENTS',Number(person.dependents)>0 ? ages(person.dependentAges).map(age=>tag('DEPENDENT',element('DependentAgeYearsCount',age))).join('') : '')
      + group('EMPLOYERS',employers)
      + demographic(person)
      + group('MILITARY_SERVICES',group('MILITARY_SERVICE',element('MilitaryStatusType',person.militaryStatus)))
      + group('RESIDENCES',residences);
    const role = tag('ROLES',tag('ROLE',tag('BORROWER',borrowerContent)+tag('ROLE_DETAIL',element('PartyRoleType','Borrower')),seq(1,borrower)));
    const tin = person.ssn ? tag('TAXPAYER_IDENTIFIERS',tag('TAXPAYER_IDENTIFIER',element('TaxpayerIdentifierType','SocialSecurityNumber')
      + element('TaxpayerIdentifierValue',person.ssn))) : '';
    return tag('PARTY',individual+group('ADDRESSES',fullAddress(person.mailingSame==='No' ? person.mailing
      : person.mailingSame==='Yes' ? list(person.addresses).find(row=>row.type==='Current') : null,'Mailing'))+role+tin,' SequenceNumber="'+(index+1)+'"');
  }).join('');

  const loan = draft.loan;
  const collateral = group('COLLATERALS',tag('COLLATERAL',tag('SUBJECT_PROPERTY',address(loan)+group('PROPERTY_DETAIL',
    select(loan,[['units','FinancedUnitCount'],['value','PropertyEstimatedValueAmount'],['occupancy','PropertyUsageType']]))
    + (loan.purpose==='Purchase' ? group('SALES_CONTRACTS',group('SALES_CONTRACT',group('SALES_CONTRACT_DETAIL',element('SalesContractAmount',loan.value)))) : ''))));
  // UWM doesn't pick up rent from the address, so it also goes in as a present housing expense, once per address.
  const rented = new Map(draft.borrowers.filter((person,index) => !index || person.ssn).map(person=>list(person.addresses).find(row=>row.type==='Current' && row.basis==='Rent' && row.rent))
    .filter(Boolean).reverse().map(row=>[String(row.street).trim().toLowerCase(),Number(row.rent)||0]));
  const rent = [...rented.values()].reduce((sum,amount)=>sum+amount,0);
  const housing = rent ? tag('HOUSING_EXPENSES',tag('HOUSING_EXPENSE',element('HousingExpensePaymentAmount',rent)+element('HousingExpenseTimingType','Present')+element('HousingExpenseType','Rent'))) : '';
  const terms = group('LOANS',tag('LOAN',housing+group('TERMS_OF_LOAN',element('BaseLoanAmount',loan.amount)+element('LienPriorityType','FirstLien')+select(loan,[['purpose','LoanPurposeType'],['mortgageType','MortgageType']])),' LoanRoleType="SubjectLoan" xlink:label="LOAN_1"'));
  const deal = group('ASSETS',assets.join(''))+collateral+group('EXPENSES',expenses.join(''))+group('LIABILITIES',liabilities.join(''))+terms+tag('PARTIES',parties)
    + group('RELATIONSHIPS',relationships.join(''));
  return '<?xml version="1.0" encoding="UTF-8"?>\n'+tag('MESSAGE',
    tag('ABOUT_VERSIONS',tag('ABOUT_VERSION',element('CreatedDatetime',createdAt)))+
    tag('DEAL_SETS',tag('DEAL_SET',tag('DEALS',tag('DEAL',deal)))),
    ' xmlns="'+namespace+'" xmlns:ULAD="'+ulad+'" xmlns:xlink="'+xlink+'" MISMOReferenceModelIdentifier="3.4.032420160128"');
}
