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
  panel.append(title,review,status,details);
  container.append(panel);

  async function request(action) {
    const {data} = await client.auth.getSession();
    if (!data.session) throw new Error('Sign in to Manager again.');
    const result = await fetch('https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-application',{
      method:'POST',cache:'no-store',credentials:'omit',
      headers:{'Content-Type':'application/json',apikey:'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk',Authorization:'Bearer '+data.session.access_token},
      body:JSON.stringify({action,leadId}),
    });
    if (!result.ok) {
      const body=await result.json();
      throw new Error(body.error || 'The application could not be opened.');
    }
    return result;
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

  review.addEventListener('click',async()=>{
    review.disabled=true;
    status.textContent='Opening…';
    details.replaceChildren();
    try {
      const result=await request('adminReview');
      const record=await result.json();
      if (!panel.isConnected || panel.closest('[aria-hidden=true]')) return;
      status.textContent='Submitted '+new Date(record.submittedAt).toLocaleString();
      record.draft.borrowers.forEach(({ssn,ssnOnFile,...borrower},index)=>{
        const label=index?'Co-borrower':'Borrower';
        appendValue(label,borrower);
        appendValue(label+' · SSN',ssnOnFile?'•••-••-••••':'Unavailable');
      });
      appendValue('Loan',record.draft.loan);
      const exportButton=document.createElement('button');
      exportButton.type='button';
      exportButton.textContent='Download MISMO 3.4 XML';
      exportButton.disabled=!record.canExport;
      exportButton.addEventListener('click',async()=>{
        exportButton.disabled=true;
        try {
          const result=await request('adminExport');
          const url=URL.createObjectURL(await result.blob());
          const link=document.createElement('a');
          link.href=url;link.download='mortgage-application.xml';link.click();
          setTimeout(()=>URL.revokeObjectURL(url),1000);
        } catch(error){status.textContent=error.message;}
        finally {exportButton.disabled=false;}
      });
      details.append(exportButton);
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
    } catch(error){status.textContent=error.message;}
    finally {review.disabled=false;}
  });

  const observer=new MutationObserver(()=>{
    if (!panel.isConnected || panel.closest('[aria-hidden=true]')) {
      status.textContent='';
      details.replaceChildren();
      observer.disconnect();
    }
  });
  const drawer=container.closest('.drawer');
  if (drawer) observer.observe(drawer,{attributes:true,attributeFilter:['aria-hidden'],subtree:true});
};
