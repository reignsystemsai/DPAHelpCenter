(() => {
  const url = new URL(location.href);
  const action = url.searchParams.get('credit_action');
  const lead = url.searchParams.get('lead');
  const titles = {
    'paid-self':'Request the Instant Credit Prep Plan',
    'paid-review':'Request Credit Review + Plan',
    'paid-full':'Request the Credit Pathway',
    'paid-sweep':'Request Credit Sweep + Tradeline Assessment',
    'outside-30':'Check back in 30 days',
    'outside-60':'Check back in 60 days',
    'outside-90':'Check back in 90 days',
    'outside-other':'Choose a check-back date',
    free:'Start free in PREPHUB',
    'going-well':'Confirm your plan is going well',
    'not-started':'Confirm you haven’t started your plan',
  };
  const panel=url.searchParams.get('credit_panel');
  if (['reports','flags','disputes','followup','plans'].includes(panel)) {
    const waitForCredit=new MutationObserver(() => {
      if (document.body.classList.contains('prep-locked')) return;
      const link=panel==='plans'?document.querySelector('#cp-plan-options'):
        document.querySelector('[data-workbook="'+panel+'"]');
      if(!link||!link.getClientRects().length)return;
      waitForCredit.disconnect();
      if(panel==='plans')link.scrollIntoView({block:'start'});
      else if(link.getAttribute('aria-expanded')!=='true')link.click();
    });
    waitForCredit.observe(document.body,{attributes:true,subtree:true,attributeFilter:['hidden','class']});
  }
  if (!lead || !Object.hasOwn(titles, action)) return;

  function showAction() {
    const dialog = document.createElement('dialog');
    dialog.style.cssText='margin:auto;max-width:440px;width:calc(100% - 32px);border:0;border-radius:12px;padding:24px;color:#07122b';
    dialog.innerHTML=`<form><h2 id="credit-action-title"></h2><p data-detail></p>
      <label data-date hidden>Check-back date <input type="date" name="checkBack"></label>
      <p role="status" aria-live="polite"></p>
      <button type="submit">Confirm</button> <button type="button" data-close>Close</button>
    </form>`;
    dialog.setAttribute('aria-labelledby','credit-action-title');
    dialog.querySelector('h2').textContent=titles[action];
    if(action.startsWith('paid-'))dialog.querySelector('[data-detail]').textContent=
      'Our team will follow up about this plan. Nothing is charged here.';
    const form=dialog.querySelector('form');
    const field=form.elements.checkBack;
    const status=dialog.querySelector('[role=status]');
    const submit=form.querySelector('[type=submit]');
    const nonce=crypto.randomUUID();
    field.required=action==='outside-other';
    dialog.querySelector('[data-date]').hidden=!field.required;
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    form.onsubmit=async event=>{
      event.preventDefault();
      submit.disabled=true;
      try{
        // Use the exact same workbook action as the plan card on the website.
        if(action.startsWith('paid-'))await window.PrepHubWorkbook.requestPlan(action.slice(5));
        const {data,error}=await window.PrepHubAccount.rpc('prephub_credit_journey_action',
          {p_lead:lead,p_action:action,p_date:field.value||null,p_nonce:nonce});
        if(error||!data?.saved)throw Error(error?.message||'The choice could not be saved');
        status.textContent='Saved.';
        url.searchParams.delete('credit_action');
        history.replaceState(history.state,'',url);
        if(action==='free'){
          dialog.close();
          const reports=document.querySelector('[data-workbook=reports]');
          if(reports?.getAttribute('aria-expanded')==='false')reports.click();
          reports?.scrollIntoView({behavior:'smooth'});
        }
        if(action.startsWith('paid-'))await window.PrepHubWorkbook?.reload();
      }catch(error){
        status.textContent=error.message;
        submit.disabled=false;
      }
    };
    document.body.append(dialog);
    dialog.showModal();
  }
  window.addEventListener('prephub-assessment-loaded',showAction,{once:true});
})();
