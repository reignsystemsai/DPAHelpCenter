(() => {
  'use strict';
  const apiUrl = 'https://fklchtsxahepzfzgcqdp.supabase.co';
  const publishableKey = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
  const el = id => document.getElementById(id);
  if (!window.supabase) {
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
  const steps = ['Privacy and electronic records','Borrower','Co-borrower','Address history','Employment and income','Assets and liabilities','Real estate owned','Loan and property','Declarations','Military service','Optional demographic information','Review and submit'];
  const yesNo = ['Yes','No'];
  const states = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
  const occupancy = [['PrimaryResidence','Primary residence'],['SecondHome','Second home'],['Investment','Investment property']];
  const address = [['street','Street address'],['unit','Unit'],['city','City'],['state','State',states],['postal','ZIP code']];
  const contact = [['firstName','Legal first name'],['middleName','Middle name'],['lastName','Legal last name'],['suffix','Suffix'],['email','Email','email'],['phone','Phone','tel'],['birthDate','Date of birth','date'],['maritalStatus','Marital status',['Married','Separated','Unmarried']],['dependents','Number of dependents','integer']];
  const questions = [
    ['occupy','Will you occupy the property as your primary residence?'],['priorOwnership','Have you owned a property in the past three years?'],
    ['sellerRelationship','Do you have a family or business relationship with the seller?'],['borrowedFunds','Are you borrowing any funds for this transaction that you have not disclosed?'],
    ['otherMortgage','Are you applying for another mortgage before closing?'],['otherCredit','Are you applying for other credit before closing?'],
    ['cleanEnergyLien','Will the property be subject to a priority clean-energy lien?'],['cosigned','Are you a co-signer or guarantor on debt not disclosed here?'],
    ['judgments','Are there outstanding judgments against you?'],['delinquency','Are you delinquent or in default on a federal debt?'],
    ['lawsuit','Are you in a lawsuit where you may have personal financial liability?'],['deedInLieu','Have you transferred title in lieu of foreclosure in the past seven years?'],
    ['shortSale','Have you completed a short sale in the past seven years?'],['foreclosure','Has a property been foreclosed on in the past seven years?'],
    ['bankruptcy','Have you declared bankruptcy in the past seven years?'],
  ];
  let token, leadId, draft, step = 0, revision = 0, noticeVersion, lender, disclosuresUrl, consent = false, agreed = false, attested = false, busy = false;
  let qa = false;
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
    input.addEventListener('input',()=>{record[key]=input.value;});
    wrapper.append(input);
    return wrapper;
  }
  function row(record,options) {
    const container = node('div',null,'row');
    options.forEach(option=>container.append(field(record,option)));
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
  function repeat(box,holder,key,title,options,seed = {}) {
    holder[key] ||= [];
    const current = holder[key];
    box.append(node('h2',title));
    current.forEach((entry,index)=>{
      const item = group(title+' '+(index+1));
      item.append(row(entry,options),button('Remove entry',()=>{current.splice(index,1);render();}));
      box.append(item);
    });
    if (current.length < 16) box.append(button('Add '+title.toLowerCase(),()=>{current.push({...seed});render();}));
  }
  function applyForEach(renderPerson) {
    draft.borrowers.slice(0,1).forEach((person,index)=>{
      const box = group(index ? 'Co-borrower' : 'Borrower');
      renderPerson(box,person); fields.append(box);
    });
  }
  function voluntaryChoices(box,demo,key,title,values) {
    const item = group(title);
    const refusal = key+'Declined';
    demo[key] ||= [];
    values.forEach(([code,label]) => item.append(checkbox(label,demo[key].includes(code),checked=>{
      demo[key] = demo[key].filter(value=>value!==code);
      if (checked) {demo[key].push(code);demo[refusal]=false;}
      render();
    })));
    item.append(checkbox('I do not wish to provide this information',!!demo[refusal],checked=>{
      demo[refusal]=checked;
      if (checked) {
        demo[key]=[];
        const related = key==='ethnicity' ? ['ethnicityOrigin','ethnicityOther'] : key==='race'
          ? ['asianDesignation','pacificDesignation','tribe','asianOther','pacificOther'] : [];
        related.forEach(field=>delete demo[field]);
      }
      render();
    }));
    box.append(item);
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
      fields.append(row(person,contact));
      // One box, right with their details. It goes away once their agreement is saved.
      if (!lender && !agreed) {
        const box = checkbox('I’ve read the ',consent,checked=>{consent=checked;el('next').disabled=el('save').disabled=!checked;});
        const privacy = node('a','Privacy Policy');
        privacy.href = disclosuresUrl; privacy.target = '_blank'; privacy.rel = 'noopener noreferrer';
        const words = node('span');
        words.append(box.lastChild,privacy,document.createTextNode(' and agree to save and submit my application electronically.'));
        box.append(words);
        fields.append(box);
      }
      if (lender) fields.append(row(person,[['ssn',person.ssnOnFile?'Replace Social Security number (saved and masked)':'Social Security number','password']]));
    },
    () => {
      const joint = draft.borrowers.length > 1;
      fields.append(node('p','Your co-borrower signs in separately to submit their information. You can see their completion status here.'),
        checkbox('I intend to apply jointly',joint,checked=>{
          if (jointInvitation) {render();return;}
          if (checked) draft.borrowers.push({});
          else draft.borrowers.splice(1);
          render();
        }));
      if (!joint) return;
      const holder=draft.borrowers[1];
      const email=row(holder,[['email','Co-borrower’s email address','email']]);
      fields.append(email);
      if (jointInvitation) {
        email.querySelector('input').readOnly=true;
        const url = new URL('/application/',location.origin);
        url.searchParams.set('coBorrower',jointInvitation);
        const share = document.createElement('input');
        share.type='url';share.value=url.href;share.readOnly=true;share.setAttribute('aria-label','Co-borrower invitation link');
        const copy = button('Copy invitation link',async()=>{
          try {await navigator.clipboard.writeText(url.href);status.textContent='Invitation link copied.';}
          catch {share.select();status.textContent='Copy the selected link to share it.';}
        });
        fields.append(node('p',jointSubmitted?'Co-borrower information submitted.':'Share this link with your co-borrower. It will only open for their verified email.'),share,copy);
        if (!jointSubmitted) fields.append(button('Cancel invitation',async event=>{
          const control=event.currentTarget;
          control.disabled=true;
          try {await request('cancelCoBorrower',{leadId});jointInvitation=undefined;render();}
          catch(error){status.textContent=error.message;}
          finally{control.disabled=false;}
        }));
      } else fields.append(button('Create co-borrower invitation',async event=>{
        const control = event.currentTarget;
        control.disabled=true;
        try {
          await persist(step,false,false,false);
          const result = await request('inviteCoBorrower',{leadId});
          jointInvitation=result.coBorrowerToken;jointSubmitted=result.coBorrowerSubmitted;
          render();
        } catch(error){status.textContent=error.message;}
        finally{control.disabled=false;}
      }));
    },
    () => applyForEach((box,p)=>repeat(box,p,'addresses','Residence',[
      ['type','Residence type',['Current','Former','Mailing']],...address,['months','Months at address','integer'],['basis','Housing',['Own','Rent','LivingRentFree']],
    ], {type:(p.addresses||[]).length?'Former':'Current'})),
    () => applyForEach((box,p)=>{
      repeat(box,p,'employment','Employment record',[['status','Status',['Current','Previous']],['name','Employer or business'],['position','Position'],['street','Employer address'],['phone','Employer phone','tel'],['start','Start date','date'],['end','End date','date'],['selfEmployed','Self-employed?',yesNo],['monthly','Gross monthly base income','money']],{status:(p.employment||[]).length?'Previous':'Current'});
      box.append(node('p','Include alimony, child support, or separate maintenance only if you want it considered.'));
      repeat(box,p,'otherIncome','Other income',[['type','Income source',[['SocialSecurity','Social Security'],['Pension','Pension'],['MilitaryEntitlements','Military entitlements'],['Alimony','Alimony'],['ChildSupport','Child support'],['Other','Other']]],['monthly','Monthly income','money']]);
    }),
    () => applyForEach((box,p)=>{
      repeat(box,p,'assets','Asset',[['type','Type',[['CheckingAccount','Checking'],['SavingsAccount','Savings'],['RetirementFund','Retirement'],['Stocks','Stocks'],['Other','Other']]],['institution','Financial institution'],['value','Cash or market value','money']]);
      repeat(box,p,'liabilities','Liability',[['type','Type',[['Installment','Installment'],['Revolving','Revolving'],['MortgageLoan','Mortgage'],['LeasePayment','Lease'],['Other','Other']]],['creditor','Creditor'],['balance','Unpaid balance','money'],['payment','Monthly payment','money']]);
    }),
    () => applyForEach((box,p)=>repeat(box,p,'properties','Property',[...address,['value','Estimated value','money'],['balance','Total mortgage balance','money'],['expenses','Monthly expenses','money'],['occupancy','Property use',occupancy],['disposition','Disposition',[['Retain','Retain'],['PendingSale','Pending sale'],['Sold','Sold']]]])),
    () => fields.append(row(draft.loan,[['purpose','Loan purpose',[['Purchase','Purchase'],['Refinance','Refinance']]],['amount','Loan amount requested','money'],['value','Estimated property value','money'],['occupancy','Intended occupancy',occupancy],['units','Units','integer'],...address])),
    () => applyForEach((box,p)=>{
      p.declarations ||= {};
      box.append(row(p.declarations,[['citizenship','Citizenship or residency',[['USCitizen','U.S. citizen'],['PermanentResidentAlien','Permanent resident'],['NonPermanentResidentAlien','Non-permanent resident']]],...questions.map(([key,label])=>[key,label,yesNo])]));
    }),
    () => applyForEach((box,p)=>box.append(row(p,[['militaryServed','Have you or your deceased spouse served in the U.S. Armed Forces?',yesNo],['militaryStatus','Service status',[['ActiveDuty','Active duty'],['Veteran','Veteran'],['ReserveNationalGuard','Reserve or National Guard'],['SurvivingSpouse','Surviving spouse']]]] ))),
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
      fields.append(node('p','Use the section list to review your entries before submission. SSNs remain masked outside the entry fields.'),
        node('p',lender ? 'Receiving lender: '+lender : 'Prepared for the DPA Help Center','note'),
        node('p','Borrower: '+[draft.borrowers[0].firstName,draft.borrowers[0].lastName].filter(Boolean).join(' ')),
        checkbox('I certify that the information is accurate to the best of my knowledge and intend to submit it for review.',attested,checked=>{attested=checked;el('next').disabled=!checked;}));
    },
  ];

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
  function render() {
    fields.replaceChildren();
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
    el('next').disabled = (!consent && step===firstStep()) || (!attested && step===steps.length-1);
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
        node('p','Your co-borrower can now finish the application. No credit report was pulled.','lead'));
    } else {
      const list = node('ol',null,'next'), review = node('li'), talk = node('li');
      review.append(node('b','We review your application'),node('span','Our team goes over everything you sent.'));
      if (call?.completed) talk.append(node('b','Your call with Douglas is complete'),node('span','Questions? Reach us anytime using the contact below.'));
      else if (call?.slot) {
        const time = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'long',month:'long',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(call.slot));
        talk.append(node('b','Your call with Douglas'),node('span',time+' ET. You’re already booked.'));
      } else {
        const go = node('a','Pick a time','button');
        go.href = call?.url || '/book/';
        talk.append(node('b','Book your call with Douglas'),node('span','Go over your application and your next step.'),go);
      }
      list.append(review,talk);
      done.replaceChildren(node('p','Application received','kicker'),node('h1',first ? 'Your application is in, '+first+'.' : 'Your application is in.'),
        node('p','You did the hard part. No credit report was pulled.','lead'),list);
    }
    window.scrollTo(0,0);
    done.focus({preventScroll:true});
  }
  async function persist(target, exit = false, submit = false, redraw = true) {
    if (qa) { if(!exit&&!submit){step=target;render();} return; }
    if (busy || !consent) return;
    busy = true;
    status.textContent = 'Saving…';
    const previousFocus = document.activeElement;
    editor.inert = true;
    el('steps').inert = true;
    try {
      const result = await request(submit?'submit':'save',{leadId, draft, step:target,revision,noticeVersion,consent,attested});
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
  editor.addEventListener('submit',evt=>{evt.preventDefault();persist(nextStep(1),false,step===steps.length-1);});
  el('back').addEventListener('click',()=>persist(nextStep(-1)));
  el('save').addEventListener('click',()=>persist(step,true));
  window.addEventListener('pagehide',()=>{if (draft) {draft=null;fields.replaceChildren();} });
  window.addEventListener('pageshow',event=>{if(event.persisted) location.reload();});
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='TOKEN_REFRESHED') token=session?.access_token;
    if(event==='SIGNED_OUT') location.reload();
  });
  const startForm = el('application-start');
  const stateSelector = startForm.elements.namedItem('state');
  const assistanceAmounts = new Map([['FL', '$35,000'], ['GA', '$12,500']]);
  function showApplicationOffer(state) {
    const amount = assistanceAmounts.get(state);
    el('application-offer-title').textContent = amount ? 'Get up to '+amount : 'Assistance Starts Here';
    el('application-offer-qualification').hidden = !amount;
  }
  stateSelector.addEventListener('change', () => showApplicationOffer(stateSelector.value));
  showApplicationOffer(stateSelector.value);
  const resume = el('application-resume');
  const loginStatus = el('application-login-status');
  const ref = params.get('lead') || '';
  async function emailApplicationLink(event, action) {
    event.preventDefault();
    const submit = event.submitter;
    submit.disabled = true;
    loginStatus.textContent = 'Requesting your secure link…';
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      await request(action,fields);
      loginStatus.textContent = action === 'start_intake'
        ? 'Check your email for a secure link to continue your application. You can use this page to request a new link anytime.'
        : 'If there is an application for this email, check your inbox for a secure resume link.';
    } catch (error) {loginStatus.textContent=error.message;}
    finally {submit.disabled=false;}
  }
  startForm.addEventListener('submit',event=>emailApplicationLink(event,'start_intake'));
  resume.querySelector('form').addEventListener('submit',event=>emailApplicationLink(event,'resume_link'));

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
      el('opening').textContent = 'Opening your secure application…';
      startForm.hidden = true;
      resume.hidden = true;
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
      const entry = await window.dpaPersonalEntry.redeem(client, entryToken, 'application');
      session = entry.session;
      leadReference = entry.leadId;
      const verifiedUrl = new URL(location.href);
      verifiedUrl.searchParams.set('lead', leadReference);
      history.replaceState(history.state, '', verifiedUrl);
      window.dpaPersonalEntry.trackEmailTouch(emailTouch);
    } else if (emailToken && !coBorrowerOnly) {
      history.replaceState(null,'',location.pathname+location.search);
      el('opening').textContent = 'Opening your secure application…';
      startForm.hidden = true;
      resume.hidden = true;
      const verified = await client.auth.verifyOtp({token_hash:emailToken,type:'email'});
      if (verified.error || !verified.data.session) throw Error('This link could not be opened. Request a new secure link below.');
      session=verified.data.session;
      token=session.access_token;
      const claimed=await request('redeem_start',{startId:link.get('request')});
      selectedLead=claimed.leadId;
    } else {
      const {data} = await client.auth.getSession();
      session=data.session;
    }
    if (!session) {
      if (coBorrowerOnly) {
        startForm.hidden=true;
        resume.hidden=true;
        el('application-offer').hidden=true;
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
      return;
    }
    token=session.access_token;
    const result=await request('load',selectedLead?{leadId:selectedLead}:{leadReference});
    qa=result.qa===true;
    ({draft,leadId,revision,noticeVersion,lender,disclosuresUrl} = result);
    if (!lender) skippedSteps.add(0).add(10);
    consent=agreed=result.consented;
    jointInvitation=result.coBorrowerToken;jointSubmitted=result.coBorrowerSubmitted;
    step=consent && !skippedSteps.has(result.step)?result.step:firstStep();
    if (result.submittedAt) {receipt(result.call);return;}
    if(qa)el('application-offer').hidden=true;
    else showApplicationOffer(result.leadState);
    startForm.hidden=true;resume.hidden=true;
    el('opening').hidden=true;loginStatus.hidden=true;
    el('intro').hidden=coBorrowerOnly;
    el('workspace').hidden=false;
    document.body?.classList.add('working');
    render();
  })().catch(error=>{
    el('opening').textContent=error.message==='No application is linked to this account yet.'&&!coBorrowerOnly
      ? 'Start your DPA Help Center application below.' : error.message;
    if(!coBorrowerOnly){startForm.hidden=false;resume.hidden=false;}
  });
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
