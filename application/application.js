(() => {
  'use strict';
  const apiUrl = 'https://fklchtsxahepzfzgcqdp.supabase.co';
  const publishableKey = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
  const el = id => document.getElementById(id);
  if (!window.supabase) {
    el('intro').hidden = false;
    el('opening').textContent = 'The secure session could not load. Refresh to try again.';
    return;
  }
  const client = window.supabase.createClient(apiUrl,publishableKey,{auth:{storageKey:'dpa-prephub-auth-v2'}});
  const params = new URLSearchParams(location.search);
  const coBorrowerToken = params.get('coBorrower');
  const coBorrowerOnly = coBorrowerToken !== null;
  if (!coBorrowerOnly) window.DpaGoogleTracking?.event("begin_application");
  const skippedSteps = new Set(coBorrowerOnly?[2,7]:[]);
  let jointInvitation, jointSubmitted = false;
  const steps = ['Privacy and electronic records','Borrower','Co-borrower','Address history','Employment and income','Assets and liabilities','Real estate owned','Loan and property','Declarations','Military service','Demographic information','Credit permission','Review and submit'];
  const yesNo = ['Yes','No'];
  const states = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
  const occupancy = [['PrimaryResidence','Primary residence'],['SecondHome','Second home'],['Investment','Investment property']];
  const address = [['street','Street address'],['unit','Unit'],['city','City'],['state','State',states],['postal','ZIP code']];
  const hasPartner = person => person.maritalStatus==='Unmarried' && person.domesticRelationship==='Yes';
  const contact = [['firstName','Legal first name'],['middleName','Middle name'],['lastName','Legal last name'],['suffix','Suffix'],['email','Email','email'],['phone','Phone','tel'],['birthDate','Date of birth','date'],['citizenship','Citizenship or residency',[['USCitizen','U.S. citizen'],['PermanentResidentAlien','Permanent resident'],['NonPermanentResidentAlien','Non-permanent resident']]],['maritalStatus','Marital status',['Married','Separated','Unmarried']],['dependents','Number of dependents','integer'],
    ['dependentAges','Ages of dependents, like 4, 9, 12','text',person=>Number(person.dependents)>0],
    ['domesticRelationship','Does someone who isn’t your legal spouse have property rights like a spouse would?',yesNo,person=>person.maritalStatus==='Unmarried'],
    ['domesticType','Type of relationship',[['CivilUnion','Civil union'],['DomesticPartnership','Domestic partnership'],['RegisteredReciprocalBeneficiaryRelationship','Registered reciprocal beneficiary'],['Other','Other']],hasPartner],
    ['domesticState','State where it was formed',states,hasPartner]];
  const questions = [
    ['occupy','Will you occupy the property as your primary residence?'],['priorOwnership','Have you owned any part of another property in the past three years?',says=>says.occupy==='Yes'],
    ['sellerRelationship','Do you have a family or business relationship with the seller?'],['borrowedFunds','Are you borrowing money for this home, or getting money from someone like the seller or a realtor, that isn’t on this application?'],
    ['otherMortgage','Have you applied, or will you apply before closing, for a mortgage on another property that isn’t on this application?'],['otherCredit','Have you applied, or will you apply before closing, for any new credit, like a loan or credit card, that isn’t on this application?'],
    ['cleanEnergyLien','Will the property have a lien that gets paid before the mortgage, like a clean-energy lien paid through property taxes?'],['cosigned','Are you a co-signer or guarantor on debt not disclosed here?'],
    ['judgments','Are there outstanding judgments against you?'],['delinquency','Are you delinquent or in default on a federal debt?'],
    ['lawsuit','Are you in a lawsuit where you may have personal financial liability?'],['deedInLieu','Have you transferred title in lieu of foreclosure in the past seven years?'],
    ['shortSale','In the past seven years, did you sell a home in a short sale or before foreclosure, where the lender took less than you owed?'],['foreclosure','Has a property been foreclosed on in the past seven years?'],
    ['bankruptcy','Have you declared bankruptcy in the past seven years?'],
    ['counseling','Have you completed a HUD-approved homebuyer class or counseling?'],
  ];
  const followUps = {
    priorOwnership:[['priorUse','What type of property was it?',[['PrimaryResidence','Primary residence'],['FHASecondaryResidence','FHA secondary residence'],['SecondHome','Second home'],['Investment','Investment property']],says=>says.occupy==='Yes' && says.priorOwnership==='Yes'],
      ['priorTitle','How did you hold title?',[['Sole','By yourself'],['JointWithSpouse','With your spouse'],['JointWithOtherThanSpouse','With someone else']],says=>says.occupy==='Yes' && says.priorOwnership==='Yes']],
    borrowedFunds:[['borrowedAmount','How much is it?','money',says=>says.borrowedFunds==='Yes']],
  };
  let rules, token, leadId, draft, step = 0, revision = 0, noticeVersion, lender, disclosuresUrl, consent = false, agreed = false, attested = false, coAttested = false, busy = false;
  const ready = () => attested && (!together() || coAttested);
  let qa = false, opened = false, sendWhenOpen = false;
  const fields = el('fields');
  const editor = el('editor');
  const status = el('status');

  function node(tag,value,cls) {
    const item = document.createElement(tag);
    if (value) item.textContent = value;
    if (cls) item.className = cls;
    return item;
  }
  function button(label, action) {
    const item = node('button',label);
    item.type = 'button';
    item.addEventListener('click',action);
    return item;
  }
  function field(record,[key,label,type='text']) {
    const wrapper = node('label',label,'field');
    const input = document.createElement(Array.isArray(type) ? 'select' : 'input');
    if (Array.isArray(type)) {
      input.add(new Option('Choose…',''));
      for (const entry of type) input.add(Array.isArray(entry) ? new Option(entry[1],entry[0]) : new Option(entry,entry));
    } else {
      input.type = ['money','integer'].includes(type) ? 'number' : type;
      if (input.type === 'number') { input.min = '0'; input.step = type === 'integer' ? '1' : '0.01'; }
      input.maxLength = type === 'password' ? 11 : 150;
      if (type === 'password') input.inputMode = 'numeric';
    }
    input.value = record[key] ?? '';
    input.dataset.key = key;
    input.addEventListener('input',()=>{record[key]=input.value;});
    wrapper.append(input);
    return wrapper;
  }
  // Shown with their personal details like the 1003, saved with the declarations where the export reads it.
  const said = person => { person.declarations ||= {}; return new Proxy(person,{get:(target,key)=>key==='citizenship'?target.declarations.citizenship:target[key],set:(target,key,value)=>{if(key==='citizenship')target.declarations.citizenship=value;else target[key]=value;return true;}}); };
  function row(record,options) {
    const container = node('div',null,'row');
    // The fourth part of an option says when it applies. It shows and hides as people answer.
    const shown = options.map(option=>{const item=field(record,option);container.append(item);return [item,option[3]];});
    const refresh = () => shown.forEach(([item,when])=>{if(when)item.hidden=!when(record);});
    container.addEventListener('input',refresh);
    refresh();
    return container;
  }
  function checkbox(text,checked,toggle) {
    const label = node('label',null,'check');
    const input = document.createElement('input');
    input.type = 'checkbox'; input.checked = checked;
    input.addEventListener('change',()=>toggle(input.checked));
    label.append(input,document.createTextNode(text));
    return label;
  }
  function group(title) {
    const box = node('fieldset');
    box.append(node('legend',title));
    return box;
  }
  function repeat(box,holder,key,title,options,none) {
    holder[key] ||= [];
    const current = holder[key];
    box.append(node('h2',title));
    // Some sections need an answer, so there's a way to say there's nothing to add.
    if (none && !current.length) box.append(checkbox(none[1],!!holder[none[0]],checked=>{holder[none[0]]=checked;redraw();}));
    if (none && holder[none[0]]) return;
    current.forEach((entry,index)=>{
      const item = group(title+' '+(index+1));
      item.append(row(entry,options),button('Remove entry',()=>{current.splice(index,1);redraw();}));
      box.append(item);
    });
    if (current.length < 16) box.append(button('Add '+title.toLowerCase(),()=>{current.push({});redraw();}));
  }
  // Together means both people fill it out here. With a link, the co-borrower does their part on their own.
  const together = () => draft.coBorrower === 'together' && draft.borrowers.length > 1;
  const nameOf = (person,fallback) => String(person?.firstName || '').trim() || fallback;
  function applyForEach(renderPerson) {
    draft.borrowers.slice(0,together() ? 2 : 1).forEach((person,index)=>{
      const box = group(together() ? nameOf(person,index ? 'Co-borrower' : 'Borrower') : 'Borrower');
      renderPerson(box,person,index); fields.append(box);
    });
  }
  // Address history has to cover 2 years.
  const historyMonths = 24;
  const monthsCovered = person => (person.addresses || []).filter(entry=>entry.type!=='Mailing').reduce((sum,entry)=>sum+(Number(entry.months)||0),0);
  const span = total => [[Math.floor(total/12),'year'],[total%12,'month']].filter(([n])=>n).map(([n,word])=>n+' '+word+(n===1?'':'s')).join(' ') || '0 months';
  // The 1003 needs it. It is encrypted, and never shown again once saved.
  const digits = value => String(value || '').replace(/\D/g,'');
  const missingSsn = person => !person.ssnOnFile && digits(person.ssn).length !== 9;
  function ssnField(person) {
    const box = node('div',null,'ssn');
    const line = field(person,['ssn',person.ssnOnFile ? 'Social Security number (saved)' : 'Social Security number','password']);
    const input = line.querySelector('input');
    input.autocomplete = 'off';
    if (person.ssnOnFile) input.placeholder = '•••-••-••••';
    box.append(line,node('p','Encrypted and kept private.','fine'));
    return box;
  }
  const people = () => draft.borrowers.slice(0,together() ? 2 : 1);
  const shortHistory = () => people().some(person=>monthsCovered(person) < historyMonths);
  // Job history covers the same 2 years. School, military and time off count, so everyone can finish. Gaps up to a month are fine.
  const kinds = [['Job','Job'],['SelfEmployed','Self-employed'],['Military','Military'],['School','School'],['NotWorking','Not working or retired']];
  const kindOf = entry => entry.kind || (entry.selfEmployed === 'Yes' ? 'SelfEmployed' : 'Job');
  function workMonths(person) {
    const day = 86400000, now = Date.now(), from = now-730*day;
    const spans = (person.employment || []).map(entry=>[Math.max(from,Date.parse(entry.start)),entry.status==='Previous'?Math.min(now,Date.parse(entry.end)):now])
      .filter(([start,end])=>end>start).sort((a,b)=>a[0]-b[0]);
    let total = 0, reached = from;
    for (const [start,end] of spans) if (end>reached) {total += end-Math.max(start,reached);reached=end;}
    return Math.min(historyMonths,Math.floor(total/day/30.4));
  }
  const workDone = person => workMonths(person) >= historyMonths-1;
  const shortWork = () => people().some(person=>!workDone(person));
  // Redraw without jumping back to the top.
  function redraw() { status.textContent = ''; const y = window.scrollY; render(); window.scrollTo(0,y); }
  function jobHistory(box,person) {
    person.employment ||= [];
    if (!person.employment.length) person.employment.push({status:'Current'});
    const meter = node('p',null,'meter');
    const measure = () => {
      const done = workDone(person), total = workMonths(person);
      meter.classList.toggle('ok',done);
      meter.textContent = done ? '✓ 2 years covered' : 'We need 2 years. So far: '+span(total)+'.'+(total ? ' Add what you did before.' : '');
    };
    person.employment.forEach((entry,index)=>{
      const kind = kindOf(entry), previous = entry.status === 'Previous', works = !['School','NotWorking'].includes(kind);
      entry.kind = kind; entry.selfEmployed = kind==='SelfEmployed'?'Yes':'No';
      const item = group(!previous ? (index ? 'Also right now' : 'What you do now') : 'Before that');
      const type = field(entry,['kind','Type',kinds]);
      type.querySelector('select').addEventListener('change',redraw);
      const options = [];
      if (works) options.push(['name',kind==='SelfEmployed'?'Business name':kind==='Military'?'Branch':'Employer'],['position',kind==='Military'?'Rank or role':'Position']);
      if (works && kind!=='Military') options.push(['street',kind==='SelfEmployed'?'Business street address':'Employer street address'],['unit','Suite or unit'],['city','City'],['state','State',states],['postal','ZIP code'],['phone',kind==='SelfEmployed'?'Business phone':'Employer phone','tel']);
      if (kind==='School') options.push(['name','School']);
      options.push(['start','Start date','date']);
      if (previous) options.push(['end','End date','date']);
      if (works && !previous) options.push(['monthly','Monthly income before taxes','money']);
      if (kind==='Job' && !previous) options.push(['overtime','Monthly overtime, if any','money'],['bonus','Monthly bonus, if any','money'],['commission','Monthly commission, if any','money'],['tips','Monthly tips or other pay, if any','money']);
      if (works && kind!=='Military' && !previous) options.push(['related','Do you work for a family member, the home’s seller, or an agent on this purchase?',yesNo]);
      const details = row(entry,options);
      details.prepend(type);
      details.querySelectorAll('input[type=date]').forEach(input=>input.addEventListener('input',measure));
      item.append(details);
      if (index) item.append(button('Remove',()=>{person.employment.splice(index,1);redraw();}));
      box.append(item);
    });
    measure();
    box.append(meter);
    if (person.employment.length < 16) {
      const more = node('div',null,'more');
      more.append(button('Add what you did before',()=>{person.employment.push({status:'Previous'});redraw();}),
        button('Add another current job',()=>{person.employment.push({status:'Current'});redraw();}));
      box.append(more);
    }
  }
  function addressHistory(box,person) {
    person.addresses ||= [];
    if (!person.addresses.length) person.addresses.push({type:'Current'});
    const meter = node('p',null,'meter');
    const measure = () => {
      const total = monthsCovered(person), done = total >= historyMonths;
      meter.classList.toggle('ok',done);
      meter.textContent = done ? '✓ 2 years covered' : 'We need 2 years. So far: '+span(total)+'.'+(total ? ' Add where you lived before.' : '');
    };
    person.addresses.forEach((entry,index)=>{
      const item = group(index ? 'Previous address'+(person.addresses.length>2?' '+index:'') : 'Where you live now');
      const time = node('div',null,'row time');
      const parts = {years:'',left:''};
      if (entry.months !== undefined && entry.months !== '') { parts.years = Math.floor(Number(entry.months)/12); parts.left = Number(entry.months)%12; }
      const count = option => {
        const wrapper = field(parts,option);
        wrapper.querySelector('input').addEventListener('input',()=>{
          entry.months = parts.years === '' && parts.left === '' ? '' : String((Number(parts.years)||0)*12+(Number(parts.left)||0));
          measure();
        });
        return wrapper;
      };
      time.append(count(['years','Years there','integer']),count(['left','Months there','integer']));
      item.append(row(entry,[...address,['basis','Housing',['Own','Rent','LivingRentFree'].map(value=>[value,value==='LivingRentFree'?'Living rent free':value])],['rent','Monthly rent','money',row=>!index && row.basis==='Rent']]),time);
      if (index) item.append(button('Remove',()=>{person.addresses.splice(index,1);redraw();}));
      box.append(item);
    });
    measure();
    box.append(meter);
    if (person.addresses.length < 16) box.append(button('Add previous address',()=>{person.addresses.push({type:'Former'});redraw();}));
    const mail = group('Mailing address');
    person.mailing ||= {};
    const other = row(person.mailing,address);
    const same = row(person,[['mailingSame','Same as where you live now?',yesNo]]);
    const toggle = () => {other.hidden = person.mailingSame !== 'No';};
    same.addEventListener('input',toggle);
    toggle();
    mail.append(same,other);
    box.append(mail);
  }
  function voluntaryChoices(box,demo,key,title,values) {
    const item = group(title);
    const refusal = key+'Declined';
    demo[key] ||= [];
    values.forEach(([code,label]) => item.append(checkbox(label,demo[key].includes(code),checked=>{
      demo[key] = demo[key].filter(value=>value!==code);
      if (checked) {demo[key].push(code);demo[refusal]=false;}
      redraw();
    })));
    item.append(checkbox('I do not wish to provide this information',!!demo[refusal],checked=>{
      demo[refusal]=checked;
      if (checked) {
        demo[key]=[];
        const related = key==='ethnicity' ? ['ethnicityOrigin','ethnicityOther'] : key==='race'
          ? ['asianDesignation','pacificDesignation','tribe','asianOther','pacificOther'] : [];
        related.forEach(field=>delete demo[field]);
      }
      redraw();
    }));
    box.append(item);
  }
  function invitationLink() {
    const url = new URL('/application/','https://www.dpahelpcenter.com');
    url.searchParams.set('coBorrower',jointInvitation);
    const share = document.createElement('input');
    share.type='url';share.value=url.href;share.readOnly=true;share.setAttribute('aria-label','Co-borrower link');
    const copy = button('Copy link',async()=>{
      try {await navigator.clipboard.writeText(url.href);copy.textContent='Copied';}
      catch {share.select();}
    });
    return [share,copy];
  }
  const stepViews = [
    () => {
      fields.append(node('p','Receiving lender: '+lender,'note'),
        node('p','This application saves information for the receiving lender’s review. PREPHUB does not pull credit reports.'),
        node('p','Read the lender’s disclosures before entering your information.'));
      const privacy = node('a','Privacy and electronic records notices');
      privacy.href = disclosuresUrl; privacy.target = '_blank'; privacy.rel = 'noopener noreferrer';
      fields.append(privacy,checkbox('I have received the current disclosures and consent to use electronic records and signatures.',consent,checked=>{consent=checked;el('next').disabled=!checked;}));
    },
    () => {
      const person=draft.borrowers[0];
      fields.append(row(said(person),contact),ssnField(person));
      // Homepage leads agreed when they gave their name. Only someone who never saw that form gets this one line, with nothing to check.
      if (!lender && !agreed) {
        const line = node('p','By continuing, you agree to our ','fine');
        const privacy = node('a','Privacy Policy');
        privacy.href = disclosuresUrl; privacy.target = '_blank'; privacy.rel = 'noopener noreferrer';
        line.append(privacy,document.createTextNode(' and to apply electronically.'));
        fields.append(line);
      }
    },
    () => {
      const choice = draft.borrowers.length < 2 ? 'none' : together() ? 'together' : 'link';
      const list = node('div',null,'pick');
      [['none','Just me','I’m applying on my own.'],['together','We’re together now','Fill it out side by side, right here.'],
        ['link','They’ll do their part later','Send them a link. You can still finish and submit yours.']].forEach(([value,label,detail])=>{
        const option = button('',()=>choose(value));
        option.append(node('b',label),node('span',detail));
        option.setAttribute('aria-pressed',String(choice===value));
        list.append(option);
      });
      fields.append(list);
      async function choose(value) {
        if (value === choice || busy) return;
        // A link that was made but not used yet goes away when they pick something else.
        if (jointInvitation) {
          try {await request('cancelCoBorrower',{leadId});jointInvitation=undefined;jointSubmitted=false;}
          catch(error){status.textContent=error.message;return;}
        }
        const email = draft.borrowers[1]?.email || '';
        draft.borrowers.splice(1);
        draft.coBorrower = value;
        if (value !== 'none') draft.borrowers.push(email ? {email} : {});
        status.textContent = '';
        render();
      }
      if (choice === 'none') return;
      const holder = draft.borrowers[1];
      if (choice === 'together') {
        const box = group('Co-borrower');
        box.append(row(said(holder),contact),ssnField(holder));
        fields.append(box);
        return;
      }
      const email = row(holder,[['email','Co-borrower’s email address','email']]);
      fields.append(email);
      if (jointInvitation) {
        email.querySelector('input').readOnly=true;
        fields.append(node('p',jointSubmitted?'Their part is done.':'Send this to your co-borrower. It opens only for their email.'));
        if (!jointSubmitted) fields.append(...invitationLink());
      } else fields.append(button('Get their link',getLink));
    },
    () => applyForEach(addressHistory),
    () => applyForEach((box,p)=>{
      jobHistory(box,p);
      box.append(node('p','Include alimony, child support, or separate maintenance only if you want it considered.'));
      repeat(box,p,'otherIncome','Other income',[['type','Income source',[['SocialSecurity','Social Security'],['Pension','Pension'],['MilitaryEntitlements','Military entitlements'],['Disability','Disability'],['VABenefitsNonEducational','VA benefits'],['FosterCare','Foster care'],['PublicAssistance','Public assistance'],['Alimony','Alimony'],['ChildSupport','Child support'],['Other','Other']]],['monthly','Monthly income','money']]);
    }),
    () => applyForEach((box,p)=>{
      repeat(box,p,'assets','Asset',[['type','Type',[['CheckingAccount','Checking'],['SavingsAccount','Savings'],['MoneyMarketFund','Money market'],['CertificateOfDepositTimeDeposit','Certificate of deposit'],['RetirementFund','Retirement'],['Stocks','Stocks'],['MutualFund','Mutual fund'],['Bond','Bonds'],['LifeInsurance','Life insurance'],['EarnestMoneyCashDepositTowardPurchase','Escrow deposit already paid'],['GiftOfCash','Gift'],['Grant','Grant'],['Other','Other']]],['institution','Bank, or who it’s from'],['value','Amount','money'],
        ['giver','Who is giving the gift?',[['Relative','Family member'],['UnmarriedPartner','Partner'],['Employer','Employer'],['ReligiousNonProfit','Church or religious group'],['CommunityNonProfit','Nonprofit'],['Other','Someone else']],entry=>entry.type==='GiftOfCash']],['noAssets','I don’t have any accounts or savings']);
      repeat(box,p,'liabilities','Liability',[['type','Type',[['Revolving','Credit card'],['Installment','Loan, like a car or student loan'],['LeasePayment','Car lease'],['MortgageLoan','Mortgage'],['HELOC','Home equity line'],['Open30DayChargeAccount','Account paid in full each month'],['ChildSupport','Child support you pay'],['Alimony','Alimony you pay'],['Other','Other']]],['creditor','Who you pay'],['balance','Balance you owe','money',entry=>!['ChildSupport','Alimony'].includes(entry.type)],['months','Months left to pay','integer',entry=>['ChildSupport','Alimony'].includes(entry.type)],['payment','Monthly payment','money']],['noLiabilities','I don’t have any debts']);
    }),
    () => applyForEach((box,p)=>repeat(box,p,'properties','Property',[...address,['value','Estimated value','money'],['balance','Total mortgage balance','money'],['expenses','Monthly expenses','money'],['occupancy','Property use',occupancy],['disposition','Disposition',[['Retain','Retain'],['PendingSale','Pending sale'],['Sold','Sold']]],['rent','Monthly rent you collect, if any','money']],['noProperties','I don’t own any real estate'])),
    () => fields.append(node('p','Buying a single-family home'),row(draft.loan,[['value','Home price','money'],['amount','Loan amount you want','money'],['occupancy','Intended occupancy',occupancy],...address])),
    () => applyForEach((box,p)=>{
      p.declarations ||= {};
      box.append(row(p.declarations,questions.flatMap(([key,label,when])=>[[key,label,yesNo,when],...(followUps[key]||[])])));
      // Bankruptcy can be more than one chapter, so these are checkboxes.
      const chapters = node('div'), says = p.declarations;
      chapters.append(node('p','Which bankruptcy chapter? Check all that apply.'),...['7','11','12','13'].map(chapter=>checkbox('Chapter '+chapter,!!says.chapters?.includes(chapter),checked=>{
        says.chapters = (says.chapters||[]).filter(value=>value!==chapter);
        if (checked) says.chapters.push(chapter);
      })));
      const toggle = () => {chapters.hidden = says.bankruptcy !== 'Yes';};
      box.addEventListener('input',toggle);
      toggle();
      box.append(chapters);
    }),
    () => {
      // "No" moves on by itself. Continue also works without an answer.
      applyForEach((box,p)=>{
        const list = node('div',null,'pick');
        [['No','No, I didn’t serve','Skip to the next step.'],['Yes','Yes, I served','Or my late spouse did.']].forEach(([value,label,detail])=>{
          const option = button('',()=>{
            p.militaryServed = value;
            if (value==='No') delete p.militaryStatus;
            if (value==='No' && !together()) persist(nextStep(1)); else redraw();
          });
          option.append(node('b',label));
          if (value==='Yes' || !together()) option.append(node('span',detail));
          option.setAttribute('aria-pressed',String(p.militaryServed===value));
          list.append(option);
        });
        box.append(list);
        if (p.militaryServed==='Yes') box.append(row(p,[['militaryStatus','Service status',[['ActiveDuty','Active duty'],['Veteran','Veteran'],['ReserveNationalGuard','Reserve or National Guard'],['SurvivingSpouse','Surviving spouse']]]]));
      });
    },
    () => {
      fields.append(node('p','Federal law calls for collection of ethnicity, race and sex information to help ensure fair treatment of applicants and monitor compliance with fair lending and home mortgage disclosure laws.'),
        node('p','You may choose whether to provide this information. You may select more than one ethnicity and more than one race. Federal law prohibits discrimination based on this information or on your decision about providing it.'),
        node('p','When an application is taken in person and you decline to provide the information, federal rules require the lender to note ethnicity, race and sex based on visual observation or surname. This application is taken online.'));
      const link = node('a','Official demographic notice and model form');
      link.href = 'https://www.consumerfinance.gov/rules-policy/regulations/1003/b/';
      link.target = '_blank';link.rel = 'noopener noreferrer';
      fields.append(link);
      applyForEach((box,p)=>{
        p.demographics ||= {};
        voluntaryChoices(box,p.demographics,'ethnicity','Ethnicity',[['HispanicOrLatino','Hispanic or Latino'],['NotHispanicOrLatino','Not Hispanic or Latino']]);
        voluntaryChoices(box,p.demographics,'race','Race',[['AmericanIndianOrAlaskaNative','American Indian or Alaska Native'],['Asian','Asian'],['BlackOrAfricanAmerican','Black or African American'],['NativeHawaiianOrOtherPacificIslander','Native Hawaiian or Other Pacific Islander'],['White','White']]);
        if (!p.demographics.ethnicityDeclined) {
          voluntaryChoices(box,p.demographics,'ethnicityOrigin','Hispanic or Latino origin',[
            ['Mexican','Mexican'],['PuertoRican','Puerto Rican'],['Cuban','Cuban'],['Other','Other Hispanic or Latino'],
          ]);
          box.append(row(p.demographics,[['ethnicityOther','Other Hispanic or Latino origin']]));
        }
        if (!p.demographics.raceDeclined) {
          voluntaryChoices(box,p.demographics,'asianDesignation','Asian designation',[
            ['AsianIndian','Asian Indian'],['Chinese','Chinese'],['Filipino','Filipino'],['Japanese','Japanese'],
            ['Korean','Korean'],['Vietnamese','Vietnamese'],['OtherAsian','Other Asian'],
          ]);
          voluntaryChoices(box,p.demographics,'pacificDesignation','Native Hawaiian or Other Pacific Islander designation',[
            ['NativeHawaiian','Native Hawaiian'],['GuamanianOrChamorro','Guamanian or Chamorro'],['Samoan','Samoan'],
            ['OtherPacificIslander','Other Pacific Islander'],
          ]);
          box.append(row(p.demographics,[['tribe','Enrolled or principal tribe'],['asianOther','Other Asian designation'],['pacificOther','Other Pacific Islander designation']]));
        }
        voluntaryChoices(box,p.demographics,'sex','Sex',[['Female','Female'],['Male','Male']]);
      });
    },
    () => {
      const line = 'Yes, I want my credit pulled to see what programs I qualify for.';
      people().forEach((person,index)=>fields.append(checkbox((together()?nameOf(person,index?'Co-borrower':'Borrower')+': ':'')+line,!!person.creditPermission,checked=>{person.creditPermission=checked&&{version:'2026-12-29'};})));
    },
    () => {
      fields.append(node('p','Tap any step to check it before you submit.'),
        ...(lender ? [node('p','Receiving lender: '+lender,'note')] : []),
        node('p',(together()?'Borrowers: ':'Borrower: ')+draft.borrowers.slice(0,together()?2:1).map(person=>[person.firstName,person.lastName].filter(Boolean).join(' ')).filter(Boolean).join(' and ')),
        checkbox((together()?nameOf(draft.borrowers[0],'Borrower')+': ':'')+'I certify that the information is accurate to the best of my knowledge and intend to submit it for review.',attested,checked=>{attested=checked;el('next').disabled=!ready();}));
      if (together()) fields.append(checkbox(nameOf(draft.borrowers[1],'Co-borrower')+': I’m applying jointly, my information is accurate, and I agree to the Privacy Policy and to apply electronically.',coAttested,checked=>{coAttested=checked;el('next').disabled=!ready();}));
    },
  ];

  async function getLink() {
    if (busy) return;
    try {
      await persist(step,false,false,false);
      const result = await request('inviteCoBorrower',{leadId});
      jointInvitation=result.coBorrowerToken;jointSubmitted=result.coBorrowerSubmitted;
      render();
      status.textContent='Their link is ready. Copy it, then continue.';
    } catch(error){status.textContent=error.message;}
  }
  // What a step still needs before the application can go in. Empty means it's done.
  const filled = value => String(value ?? '').trim() !== '';
  function gaps() {
    const linked = draft.borrowers.length > 1 && !together() && !jointInvitation;
    return [...people().flatMap((person,index)=>rules.personGaps(person,index+1).map(([at,say])=>[at,index && at>2 ? nameOf(person,'Co-borrower')+': '+say : say])),
      ...(linked ? [[2,'Add your co-borrower’s email and get their link, or choose Just me.']] : []),
      ...(coBorrowerOnly ? [] : rules.loanGaps(draft.loan))].filter(([at])=>!skippedSteps.has(at)).sort((a,b)=>a[0]-b[0]);
  }

  async function request(action,body = {}) {
    const response = await fetch(apiUrl+'/functions/v1/prephub-application',{
      method:'POST',credentials:'omit',cache:'no-store',
      headers:{'Content-Type':'application/json',apikey:publishableKey,...(token?{Authorization:'Bearer '+token}:{})},
      body:JSON.stringify({action,...body,...(coBorrowerOnly?{coBorrowerToken}: {})}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The application is unavailable. Try again later.');
    return result;
  }

  const firstStep = () => skippedSteps.has(0) ? 1 : 0;
  // Their home price and the DPA we'd estimate at that price, on every step. It never blocks the application.
  let dealFor = null, dealSeen = null;
  const cash = n => '$'+Math.round(n).toLocaleString('en-US');
  function deal() {
    const box = el('deal');
    if (!box) return;
    if (coBorrowerOnly || qa || !opened || !leadId || !draft) {box.hidden = true;return;}
    const typed = Number(String(draft.loan?.value || '').replace(/[^0-9.]/g,'')) || 0, asked = typed>=50000 && typed<=2000000 ? typed : 0;
    const show = () => {
      const now = typed || dealSeen?.price || 0;
      box.hidden = !now && !dealSeen?.est;
      const left = node('div',''), right = node('div','');
      left.append(node('small','Home price'),node('strong',now?cash(now):'Not added yet'));
      if (step!==7) {const change = button(now?'Change':'Add',()=>persist(7));left.append(change);}
      right.append(node('small','Estimated DPA'),node('strong',dealSeen?.est?'Up to '+cash(dealSeen.est):'We’re checking for you'));
      if (dealSeen?.est) right.append(node('small','For your down payment / closing costs. It changes with the home price.'));
      box.replaceChildren(left,right);
    };
    show();
    if (dealFor===asked) return;
    dealFor = asked;
    Promise.resolve(client.rpc?.('prephub_my_funds',{p_lead:leadId,p_price:asked||null})).then(result=>{if(result?.data && dealFor===asked){dealSeen=result.data;deal();}}).catch(()=>{});
  }
  function render() {
    fields.replaceChildren();
    deal();
    el('steps').replaceChildren();
    el('step-title').textContent = steps[step];
    el('progress').textContent = 'Step '+steps.slice(0,step+1).filter((_,i)=>!skippedSteps.has(i)).length+' of '+(steps.length-skippedSteps.size);
    steps.forEach((name,index)=>{
      if (skippedSteps.has(index)) return;
      const control = button(name,()=>persist(index));
      control.disabled = !agreed && index!==firstStep();
      if (index===step) control.setAttribute('aria-current','step');
      el('steps').append(control);
    });
    el('back').disabled = step===firstStep();
    el('save').disabled = !consent;
    el('next').textContent = step===steps.length-1?'Submit application':'Save and continue';
    el('next').disabled = (!consent && step===firstStep()) || (!ready() && step===steps.length-1);
    stepViews[step]();
    const strip = el('steps'), here = strip.querySelector?.('[aria-current=step]');
    if (here) strip.scrollLeft = here.offsetLeft - strip.offsetLeft;
    if (qa) {
      fields.querySelectorAll("input, select, textarea, button").forEach(control=>{control.disabled=true;});
      el('save').hidden=true;
      el('next').disabled=step===steps.length-1;
      el('next').textContent='Continue';
      status.textContent='QA 1003 · review only. This application cannot be saved or submitted.';
    }
    el('step-title').focus();
  }
  // The last screen: it says the application is in and what happens next. "call" comes from Doug's calendar.
  function receipt(call) {
    const waiting = !coBorrowerOnly && draft?.coBorrower === 'link' && jointInvitation && !jointSubmitted;
    const first = coBorrowerOnly ? '' : String(draft?.borrowers?.[0]?.firstName || '').trim();
    editor.reset();
    fields.replaceChildren();
    draft = null;
    el('workspace').hidden = true;
    el('intro').hidden = true;
    const done = el('done');
    done.hidden = false;
    if (coBorrowerOnly) {
      done.replaceChildren(node('p','Submitted','kicker'),node('h1','Your information is in.'),
        node('p','It’s now with the application you’re on together. No credit report has been pulled yet.','lead'));
    } else {
      const list = node('ol',null,'next'), review = node('li'), talk = node('li');
      review.append(node('b','We review your application'),node('span','Our team goes over everything you sent.'));
      if (call?.completed) talk.append(node('b','Your call with your DPA specialist is complete'),node('span','Questions? Reach us anytime using the contact below.'));
      else if (call?.slot) {
        const time = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'long',month:'long',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(call.slot));
        talk.append(node('b','Your call with your DPA specialist'),node('span',time+' ET. You’re already booked.'));
      } else {
        const go = node('a','Pick a time','button');
        go.href = call?.url || '/book/';
        talk.append(node('b','Book your call with a DPA specialist'),node('span','Go over your application and your next step.'),go);
      }
      if (waiting) {
        const partner = node('li');
        partner.append(node('b','Your co-borrower’s part'),node('span','Send them this link. It opens only for their email.'),...invitationLink());
        list.append(partner);
      }
      list.append(review,talk);
      done.replaceChildren(node('p','Application received','kicker'),node('h1',first ? 'Your application is in, '+first+'.' : 'Your application is in.'),
        node('p','You did the hard part. No credit report has been pulled yet.','lead'),list);
    }
    window.scrollTo(0,0);
    done.focus({preventScroll:true});
  }
  async function persist(target, exit = false, submit = false, redraw = true) {
    if (qa) { if(!exit&&!submit){step=target;render();} return; }
    if (busy || !consent || !opened) return;
    busy = true;
    status.textContent = 'Saving…';
    const previousFocus = document.activeElement;
    editor.inert = true;
    el('steps').inert = true;
    try {
      const result = await request(submit?'submit':'save',{leadId, draft, step:target,revision,noticeVersion,consent,attested,coAttested});
      revision=result.revision;agreed=true;
      if (result.submittedAt) {
        if (submit && !coBorrowerOnly) window.DpaGoogleTracking?.event("application_submitted");
        receipt(result.call);return;
      }
      draft.borrowers.forEach(person=>{
        if (person.ssn) {person.ssnOnFile = true;person.ssn = '';}
      });
      if (exit) {location.assign(coBorrowerOnly?location.pathname+location.search:'/');return;}
      step=target;status.textContent='Saved';if(redraw)render();
    } catch(error) {status.textContent=error.message;previousFocus?.focus?.();if(!redraw)throw error;}
    finally {busy=false;editor.inert=false;el('steps').inert=false;}
  }

  function nextStep(direction) {
    let target = step+direction;
    while (skippedSteps.has(target)) target+=direction;
    return Math.min(steps.length-1,Math.max(firstStep(),target));
  }
  editor.addEventListener('submit',evt=>{
    evt.preventDefault();
    // Faster than their saved details: it goes through the moment those arrive.
    if (!opened) {sendWhenOpen = true;status.textContent = 'Saving…';return;}
    const last = step===steps.length-1;
    const noSsn = qa || !last ? -1 : people().findIndex(missingSsn);
    if (noSsn >= 0) {
      step = noSsn+1; render();
      status.textContent = 'Add the Social Security number to submit.';
      return;
    }
    const short = qa ? 0 : (step===3 || last) && shortHistory() ? 3 : (step===4 || last) && shortWork() ? 4 : 0;
    if (short) {
      if (last) {step=short;render();}
      status.textContent = short===3 ? 'Address history needs to cover the last 2 years. Add where you lived before.'
        : 'Job history needs to cover the last 2 years. Add what you did before.';
      return;
    }
    const gap = qa ? null : gaps().find(([at])=>last || at===step);
    if (gap) {
      const linking = step===2 && !together() && draft.borrowers.length>1 && !jointInvitation;
      if (linking && filled(draft.borrowers[1].email)) {getLink();return;}
      if (last) {step=gap[0];render();}
      status.textContent = gap[1];
      return;
    }
    persist(nextStep(1),false,last);
  });
  editor.addEventListener('change',()=>{if(step===7)deal();});
  el('back').addEventListener('click',()=>persist(nextStep(-1)));
  el('save').addEventListener('click',()=>persist(step,true));
  window.addEventListener('pagehide',()=>{if (draft) {draft=null;fields.replaceChildren();} });
  window.addEventListener('pageshow',event=>{if(event.persisted) location.reload();});
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='TOKEN_REFRESHED') token=session?.access_token;
    if(event==='SIGNED_OUT') location.reload();
  });
  const startForm = el('application-start');
  // Coming straight from the match page: fill in what they already told us.
  let known = null;
  try {
    known = JSON.parse(sessionStorage.getItem('dpa-apply-prefill') || 'null');
    if (known) for (const name of ['firstName','lastName','email','phone']) { const box = startForm.elements.namedItem(name); if (box && !box.value && typeof known[name] === 'string') box.value = known[name].slice(0, 254); }
  } catch { /* They can type it. */ }
  const resume = el('application-resume');
  const loginStatus = el('application-login-status');
  const ref = params.get('lead') || '';
  // Someone we've seen before types a short code here, on this page. Their file can hold a Social Security number.
  async function sendCode(action, person) {
    const {startId} = await request(action,person);
    const email = String(person.email).trim().toLowerCase();
    showIntro();
    startForm.hidden = true; resume.hidden = true;
    el('opening').textContent = 'Welcome back. Enter the code we sent to '+email.replace(/^(.)[^@]*/,'$1•••')+'.';
    const form = document.createElement('form'), input = document.createElement('input');
    form.id = 'application-code';
    input.inputMode = 'numeric'; input.autocomplete = 'one-time-code'; input.maxLength = 10; input.required = true;
    const label = node('label','Your code','field'); label.append(input);
    const open = node('button','Open my application','primary'); open.type = 'submit';
    const again = node('button','Send a new code'); again.type = 'button';
    form.append(label,open,again);
    el('application-code')?.remove();
    startForm.before(form);
    input.focus();
    form.addEventListener('submit',async event=>{
      event.preventDefault(); open.disabled = true; loginStatus.textContent = 'Opening your application…';
      try {
        const checked = await client.auth.verifyOtp({email,token:input.value.replace(/\D/g,''),type:'email'});
        if (checked.error || !checked.data.session) throw Error('That code didn’t work. Check it, or send a new one.');
        token = checked.data.session.access_token;
        const {leadId:mine} = await request('redeem_start',{startId});
        form.remove();
        await openApplication(checked.data.session,mine);
      } catch (error) {loginStatus.textContent = error.message; open.disabled = false;}
    });
    again.addEventListener('click',async()=>{
      again.disabled = true; loginStatus.textContent = '';
      try {await sendCode(action,person); loginStatus.textContent = 'If it’s been a minute since your last code, a new one is on the way.';}
      catch (error) {loginStatus.textContent = error.message; again.disabled = false;}
    });
  }
  async function emailApplicationLink(event, action) {
    event.preventDefault();
    const submit = event.submitter;
    submit.disabled = true;
    loginStatus.textContent = 'Sending your code…';
    try {
      await sendCode(action,Object.fromEntries(new FormData(event.currentTarget)));
      loginStatus.textContent = '';
    } catch (error) {loginStatus.textContent=error.message;}
    finally {submit.disabled=false;}
  }
  startForm.addEventListener('submit',event=>emailApplicationLink(event,'start_intake'));
  resume.querySelector('form').addEventListener('submit',event=>emailApplicationLink(event,'resume_link'));

  function showIntro() {
    if (!opened) {draft = null;fields.replaceChildren();}
    el('workspace').hidden = true;el('intro').hidden = false;
    document.body?.classList.remove('working');
  }
  // The borrower page is on screen right away. They can type while their saved details come in behind it.
  function openBorrowerPage() {
    if (coBorrowerOnly) return;
    draft = {borrowers:[{}],loan:{}};skippedSteps.add(0);agreed = consent = true;step = 1;
    el('steps').inert = true;
    showEditor();render();
  }
  function showEditor() {
    el('intro').hidden = true;el('workspace').hidden = false;
    document.body?.classList.add('working');
  }

  // We already have their name and number, so the most this page ever asks for is their email.
  function askEmail(problem = '') {
    showIntro();
    startForm.hidden = true; resume.hidden = false; resume.open = true;
    el('opening').textContent = (problem ? problem + ' ' : '') + 'Enter the email you gave us. We’ll send you a code and open your application.';
  }
  (async()=>{
    const link = new URLSearchParams(location.hash.slice(1));
    const entryToken = link.get('entry');
    const emailToken = link.get('application_token');
    let session;
    let selectedLead;
    let leadReference = ref;
    if (entryToken && !coBorrowerOnly) {
      const emailTouch = params.get('touch');
      const cleanUrl = new URL(location.href);
      cleanUrl.hash = '';
      cleanUrl.searchParams.delete('touch');
      history.replaceState(history.state, '', cleanUrl);
      openBorrowerPage();
      if (document.visibilityState !== 'visible') {
        await new Promise(resolve => {
          function onVisible() {
            if (document.visibilityState !== 'visible') return;
            document.removeEventListener('visibilitychange', onVisible);
            resolve();
          }
          document.addEventListener('visibilitychange', onVisible);
        });
      }
      let entry;
      try {entry = await window.dpaPersonalEntry.redeem(client, entryToken, 'application');}
      catch (error) {
        // They have saved work and tapped the link again. Still signed in: open it. If not, their code is on the way. Never the form.
        if (!error.resume?.email) throw error;
        const here = (await client.auth.getSession()).data.session;
        if (here?.user?.email?.toLowerCase() !== error.resume.email) {await sendCode('resume_link',{email:error.resume.email}); return;}
        entry = {session:here,leadId:error.resume.lead_id};
      }
      session = entry.session;
      leadReference = entry.leadId;
      const verifiedUrl = new URL(location.href);
      verifiedUrl.searchParams.set('lead', leadReference);
      history.replaceState(history.state, '', verifiedUrl);
      window.dpaPersonalEntry.trackEmailTouch(emailTouch);
    } else if (emailToken && !coBorrowerOnly) {
      history.replaceState(null,'',location.pathname+location.search);
      openBorrowerPage();
      const verified = await client.auth.verifyOtp({token_hash:emailToken,type:'email'});
      if (verified.error || !verified.data.session) throw Error('This link could not be opened. Request a new secure link below.');
      session=verified.data.session;
      token=session.access_token;
      const claimed=await request('redeem_start',{startId:link.get('request')});
      selectedLead=claimed.leadId;
    } else {
      const {data} = await client.auth.getSession();
      session=data.session;
      // Signed in as someone else on this phone: never open their file.
      if (session && known?.email && session.user?.email?.toLowerCase() !== String(known.email).trim().toLowerCase()) session=null;
    }
    if (!session) {
      if (!coBorrowerOnly && !known?.firstName) askEmail();
      if (coBorrowerOnly) {
        showIntro();
        startForm.hidden=true;
        resume.hidden=true;
        el('opening').textContent = 'Enter the email address your co-borrower used to invite you.';
        const form=document.createElement('form');
        const input=document.createElement('input');
        input.type='email';input.required=true;input.autocomplete='email';
        const label=node('label','Invited email address','field');label.append(input);
        const submit=node('button','Send sign-in link');submit.type='submit';
        const note=node('p');note.setAttribute('role','status');
        form.append(label,submit,note);
        el('intro').append(form);
        form.addEventListener('submit',async event=>{
          event.preventDefault();submit.disabled=true;
          const email=input.value.trim().toLowerCase();
          try {
            const {error}=await client.auth.signInWithOtp({email,options:{emailRedirectTo:location.href}});
            note.textContent=error?'Could not send a sign-in link. Try again.':'Check your email for your secure sign-in link.';
          } catch {note.textContent='Could not send a sign-in link. Try again.';} finally {submit.disabled=false;}
        });
      }
      else if (known?.firstName && known.lastName && known.email && known.phone) {
        // They just gave us all of this, so the form never shows again.
        showIntro(); startForm.hidden = true; resume.hidden = true;
        el('opening').textContent = 'Opening your application…';
        await sendCode('start_intake',{...known,state:'FL'});
      }
      return;
    }
    if (!draft) openBorrowerPage();
    await openApplication(session,selectedLead,leadReference);
  })().catch(error=>{
    if(coBorrowerOnly){showIntro();startForm.hidden=resume.hidden=true;el('opening').textContent=error.message;}
    else askEmail(error.message==='No application is linked to this account yet.'?'':error.message);
  });

  async function openApplication(session,selectedLead,leadReference='') {
    token=session.access_token;
    const result=await request('load',selectedLead?{leadId:selectedLead}:{leadReference});
    qa=result.qa===true;
    // The same list the server checks (supabase/functions/prephub-application/complete.mjs).
    rules=await import('/supabase/functions/prephub-application/complete.mjs?v=4');
    const typed = draft?.borrowers[0], focused = document.activeElement?.dataset?.key;
    ({draft,leadId,revision,noticeVersion,lender,disclosuresUrl} = result);
    if (lender) skippedSteps.delete(0); else skippedSteps.add(0); // privacy is on the homepage form
    opened=true;el('steps').inert=false;
    agreed=result.consented;consent=agreed||!lender;
    jointInvitation=result.coBorrowerToken;jointSubmitted=result.coBorrowerSubmitted;
    if (!coBorrowerOnly && !result.submittedAt) {draft.loan.occupancy ||= 'PrimaryResidence';draft.loan.state ||= result.leadState || '';}
    step=agreed && !skippedSteps.has(result.step)?result.step:firstStep();
    if (result.submittedAt) {receipt(result.call);return;}
    // Anything they typed while it was opening is kept, and they stay in the box they were in.
    const kept = !qa && typed ? Object.entries(typed).filter(([,value])=>typeof value==='string' && value.trim()) : [];
    const early = typed?.declarations?.citizenship;
    if (early && !qa && !coBorrowerOnly) (draft.borrowers[0].declarations ||= {}).citizenship = early;
    if (kept.length && !coBorrowerOnly) {Object.assign(draft.borrowers[0],Object.fromEntries(kept));if (!skippedSteps.has(1) && !lender) step=1;}
    showEditor();
    if (step===1 && focused && !qa) {
      // Fill in place, so the keyboard stays open.
      const person = draft.borrowers[0];
      draft.borrowers[0] = Object.assign(typed,person);
      fields.querySelectorAll('[data-key]').forEach(input=>{if (input!==document.activeElement && !input.value && said(person)[input.dataset.key]!=null) {input.value=said(person)[input.dataset.key];input.dispatchEvent(new Event('input',{bubbles:true}));}});
      if (document.activeElement?.dataset?.key && !document.activeElement.value && person[document.activeElement.dataset.key]) {document.activeElement.value=person[document.activeElement.dataset.key];document.activeElement.select?.();}
    } else render();
    if (sendWhenOpen) {sendWhenOpen=false;editor.requestSubmit();}
  }
})();


function recordTrackedApplicationVisit(){
 const current=new URL(location.href),ref=current.searchParams.get("ref");
 if(!ref||!/^[0-9a-f-]{36}$/i.test(ref))return;
 current.searchParams.delete("ref");
 history.replaceState(history.state,"",current);
 const send=()=>fetch("https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-self-audit?action=application-visit",{
  method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ref}),keepalive:true
 }).catch(()=>{});
 if(document.visibilityState==="visible")void send();
 else document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")void send();},{once:true});
}
recordTrackedApplicationVisit();
