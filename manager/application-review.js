window.mountPrepHubApplicationReview = function(container, client, leadId) {
  const panel = document.createElement('section');
  panel.className = 'drawer-section';
  const title = document.createElement('h3');
  title.textContent = 'Application';
  const status = document.createElement('p');
  status.setAttribute('role','status');
  const details = document.createElement('dl');
  const review = document.createElement('button');
  review.type = 'button';
  review.className = 'btn';
  review.textContent = 'Open submitted application';
  const lock = document.createElement('div');
  lock.className = 'two-factor';
  panel.append(title,review,status,lock,details);
  container.append(panel);

  async function request(action,extra = {}) {
    const {data} = await client.auth.getSession();
    if (!data.session) throw new Error('Sign in to Manager again.');
    const result = await fetch('https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-application',{
      method:'POST',cache:'no-store',credentials:'omit',
      headers:{'Content-Type':'application/json',apikey:'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk',Authorization:'Bearer '+data.session.access_token},
      body:JSON.stringify({action,leadId,...extra}),
    });
    if (!result.ok) {
      const body=await result.json();
      const failure = new Error(body.error || 'The application could not be opened.');
      failure.twoFactor = result.status===403 && /two-factor/i.test(failure.message);
      throw failure;
    }
    return result;
  }

  // Applications hold Social Security numbers, so opening one takes a 6-digit code from the owner's phone.
  // The first time, this also sets the phone up.
  function make(tag,text,style) {
    const item = document.createElement(tag);
    if (text) item.textContent = text;
    if (style) item.style.cssText = style;
    return item;
  }
  // The 1003 as UWM takes it, named for the client so the right one is easy to find on the upload screen.
  async function save1003(name) {
    const result=await request('adminExport');
    const url=URL.createObjectURL(await result.blob());
    const link=document.createElement('a');
    link.href=url;link.download=window.name1003(name);link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function unlock(then = () => review.click()) {
    const {data,error} = await client.auth.mfa.listFactors();
    if (error) throw error;
    const ready = data.totp.find(factor=>factor.status==='verified');
    let factorId = ready?.id;
    lock.replaceChildren();
    if (!ready) {
      // Clear out a setup that was started and never finished.
      for (const old of data.all.filter(factor=>factor.factor_type==='totp' && factor.status!=='verified')) await client.auth.mfa.unenroll({factorId:old.id});
      const setup = await client.auth.mfa.enroll({factorType:'totp',friendlyName:'DPA Manager',issuer:'DPA Help Center Manager'});
      if (setup.error) throw setup.error;
      factorId = setup.data.id;
      const {qr_code:code,secret,uri} = setup.data.totp;
      const picture = make('img','','display:block;width:190px;height:190px;margin:12px 0;background:#fff');
      picture.alt = 'Setup code for your authenticator app';
      picture.src = code;
      const link = make('a','On this phone? Open your authenticator app','display:inline-block;margin:0 0 10px;color:#021124;font-weight:700');
      link.href = uri;
      const copy = make('button','Copy the setup key instead','display:block;margin:0 0 6px');
      copy.type = 'button'; copy.className = 'secondary';
      copy.addEventListener('click',async()=>{
        try {await navigator.clipboard.writeText(secret);copy.textContent='Copied. Paste it into your authenticator app.';}
        catch {copy.textContent=secret;}
      });
      lock.append(make('strong','Set up your phone, one time only'),
        make('p','Open an authenticator app on your phone, like Google Authenticator. Tap +, then scan this code.'),picture,link,copy);
    }
    const form = make('form','','display:flex;flex-wrap:wrap;align-items:end;gap:10px;margin:12px 0');
    const label = make('label',ready?'6-digit code from your authenticator app':'Then type the 6-digit code it shows','display:grid;gap:6px;font-weight:700');
    const input = make('input','','width:180px;height:48px;padding:0 12px;border:1px solid #cfd4df;border-radius:10px;color:#021124;font-size:22px;letter-spacing:.2em');
    Object.assign(input,{type:'text',inputMode:'numeric',autocomplete:'one-time-code',maxLength:7,required:true});
    const go = make('button','Unlock','height:48px;padding:0 22px');
    go.type = 'submit'; go.className = 'primary';
    label.append(input);
    form.append(label,go);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const code = input.value.replace(/\D/g,'');
      if (code.length!==6) {status.textContent='Enter all 6 digits.';return;}
      go.disabled = true;
      status.textContent = 'Checking…';
      const checked = await client.auth.mfa.challengeAndVerify({factorId,code});
      go.disabled = false;
      if (checked.error) {status.textContent='That code didn’t work. Try the newest one.';input.select();return;}
      lock.replaceChildren();
      then();
    });
    lock.append(form);
    status.textContent = '';
    if (ready) input.focus();
  }

  function appendValue(label,value) {
    if (value === '' || value == null) return;
    if (Array.isArray(value)) {
      value.forEach((entry,index)=>appendValue(label+' '+(index+1),entry));
      return;
    }
    if (typeof value === 'object') {
      Object.entries(value).forEach(([key,entry])=>appendValue(label+' · '+key.replace(/([a-z])([A-Z])/g,'$1 $2'),entry));
      return;
    }
    const term = document.createElement('dt');
    const definition = document.createElement('dd');
    term.textContent=label;
    definition.textContent=String(value);
    details.append(term,definition);
  }

  const dots = '•••-••-••••';
  // Dots until the owner taps Show. Closing the record clears it, and each look is logged.
  function showButton(place,person) {
    const number = make('span',dots), toggle = make('button','Show','margin-left:12px');
    toggle.type = 'button';
    toggle.addEventListener('click',async()=>{
      if (toggle.textContent === 'Hide') {number.textContent=dots;toggle.textContent='Show';return;}
      toggle.disabled = true;
      try {
        const {ssn} = await (await request('adminShowSsn',{person})).json();
        if (!place.isConnected) return;
        number.textContent = ssn.replace(/^(\d{3})(\d{2})(\d{4})$/,'$1-$2-$3');
        toggle.textContent = 'Hide';
      } catch(error) {
        status.textContent = error.message;
        if (error.twoFactor) await unlock().catch(problem=>{status.textContent='Two-factor could not start: '+problem.message;});
      } finally {toggle.disabled = false;}
    });
    place.replaceChildren(number,toggle);
  }

  // What the 3.4 file can't do on its own. Items that don't apply to this client stay off the list.
  function uwmList(draft) {
    const people = draft.borrowers.filter((person,index)=>!index || person.ssnOnFile);
    const names = test => people.filter(test).map(person=>person.firstName || 'Borrower').join(' and ');
    const noPermission = names(person=>!person.creditPermission);
    const answers = people.map(person=>{
      const says = person.declarations || {};
      return (people.length>1 ? (person.firstName || 'Borrower')+': ' : '')+'owned a home in the last 3 years: '+(says.occupy === 'No' ? 'not asked, they won’t live there' : says.priorOwnership || 'ask them')+', HUD class: '+(says.counseling || 'ask them');
    }).join('. ');
    return [
      ['permission','Have credit permission before pulling credit',noPermission ? 'Not on file for '+noPermission+'. Get it in writing.' : 'On file.'],
      ['import','Import page: enter the credit score and closing date'],
      ['compare','Check names, income, home price and that it says Purchase'],
      people.length>1 && ['housing','Check rent or rent free for both borrowers'],
      people.some(person=>(person.liabilities || []).some(debt=>['Alimony','ChildSupport'].includes(debt.type))) && ['support','Liabilities: check that alimony or child support isn’t left out','UWM can mark it Exclude by itself.'],
      ['declarations','Declarations: set first-time homebuyer and HUD counseling',answers+'.'],
      ['accounts','Assets: add account numbers from their statements'],
      ['product','Pick the mortgage type, amortization and product'],
    ].filter(Boolean);
  }
  function uwmChecklist(record) {
    const box = make('div','','margin:14px 0 18px;padding:16px;border-radius:12px;background:#EFF5FF;color:#021124');
    const count = make('span','','color:#D22630;font-weight:700'), head = make('div','','display:flex;justify-content:space-between;gap:12px;margin-bottom:6px;font-size:16px');
    const checks = {...record.checks}, items = uwmList(record.draft);
    const tally = () => {const done=items.filter(([key])=>checks[key]).length;count.textContent=done===items.length?'All done':done+' of '+items.length;};
    head.append(make('strong','UWM checklist'),count);
    box.append(head);
    items.forEach(([key,label,hint])=>{
      const line = make('label','','display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-top:1px solid #D5DFF0;font-size:14px;line-height:1.4;cursor:pointer');
      const input = make('input','','flex:0 0 20px;width:20px;height:20px;margin:0;accent-color:#021124'), words = make('span',label);
      input.type = 'checkbox'; input.checked = !!checks[key];
      if (hint) words.append(make('small',hint,'display:block;color:#51607F;font-size:12.5px'));
      input.addEventListener('change',async()=>{
        input.disabled = true;
        try {
          await request('adminUwmCheck',{item:key,done:input.checked});
          if (input.checked) checks[key]=true; else delete checks[key];
          tally();
        } catch(error) {input.checked=!input.checked;status.textContent='That check didn’t save. '+error.message;}
        finally {input.disabled=false;}
      });
      line.append(input,words);
      box.append(line);
    });
    tally();
    return box;
  }

  review.addEventListener('click',async()=>{
    review.disabled=true;
    status.textContent='Opening…';
    details.replaceChildren();
    lock.replaceChildren();
    try {
      const result=await request('adminReview');
      const record=await result.json();
      if (!panel.isConnected || panel.closest('[aria-hidden=true]')) return;
      status.textContent='Submitted '+new Date(record.submittedAt).toLocaleString();
      const checklist=uwmChecklist(record);
      details.append(checklist);
      record.draft.borrowers.forEach(({ssn,ssnOnFile,...borrower},index)=>{
        const label=index?'Co-borrower':'Borrower';
        appendValue(label,borrower);
        appendValue(label+' · SSN',ssnOnFile?dots:'Unavailable');
        if (ssnOnFile) showButton(details.lastElementChild,index);
      });
      appendValue('Loan',record.draft.loan);
      const exportButton=document.createElement('button');
      exportButton.type='button';
      exportButton.textContent='Download 1003 for UWM';
      exportButton.disabled=!record.canExport;
      exportButton.addEventListener('click',async()=>{
        exportButton.disabled=true;
        try {
          const main=record.draft.borrowers[0] || {};
          await save1003([main.firstName,main.lastName].filter(Boolean).join(' '));
        } catch(error){
          status.textContent=error.message;
          if (error.twoFactor) await unlock().catch(problem=>{status.textContent='Two-factor could not start: '+problem.message;});
        }
        finally {exportButton.disabled=false;}
      });
      exportButton.style.cssText='width:100%;min-height:44px;margin-top:10px;border:0;border-radius:8px;background:#021124;color:#fff;font-weight:700;cursor:pointer';
      checklist.append(exportButton);
      if (!record.notified) {
        const retry=document.createElement('button');
        retry.type='button';
        retry.textContent='Retry notification';
        retry.addEventListener('click',async()=>{
          retry.disabled=true;
          try {
            const delivery=await (await request('retryNotification')).json();
            if (delivery.notified) {retry.remove();status.textContent='Notification accepted for delivery.';}
            else status.textContent='Notification is still pending.';
          } catch(error){status.textContent=error.message;}
          finally {retry.disabled=false;}
        });
        details.append(retry);
      }
    } catch(error){
      status.textContent=error.message;
      if (error.twoFactor) await unlock().catch(problem=>{status.textContent='Two-factor could not start: '+problem.message;});
    }
    finally {review.disabled=false;}
  });

  const observer=new MutationObserver(()=>{
    if (!panel.isConnected || panel.closest('[aria-hidden=true]')) {
      status.textContent='';
      lock.replaceChildren();
      details.replaceChildren();
      observer.disconnect();
    }
  });
  const drawer=container.closest('.drawer');
  if (drawer) observer.observe(drawer,{attributes:true,attributeFilter:['aria-hidden'],subtree:true});
  return {request,unlock,lock,status,save1003};
};
window.name1003 = name => (String(name || '').replace(/[^\p{L}\p{N} .'-]/gu,'').trim() || 'Client')+' - 1003.xml';
