export function contactNumber(phone) {
  const digits = String(phone || '').replace(/[^\d]/g,'');
  const normalized = digits.length === 10 ? '1'+digits : digits;
  return normalized.length >= 8 && normalized.length <= 15 ? normalized : '';
}

export function phoneActions(phone, escape) {
  const normalized = contactNumber(phone);
  if (!normalized) return '<span class="ph-no-phone">Phone unavailable</span>';
  const shown = normalized.length===11 && normalized.startsWith('1') ?
    `(${normalized.slice(1,4)}) ${normalized.slice(4,7)}-${normalized.slice(7)}` : '+'+normalized;
  return `<div class="ph-phone"><span>${escape(shown)}</span><div class="ph-contact-buttons">
    <a href="tel:+${normalized}" aria-label="Call ${escape(shown)}">Call</a>
    <a href="sms:+${normalized}" aria-label="Text ${escape(shown)}">Text</a></div></div>`;
}

const initials = name => String(name || '').trim().split(/\s+/).slice(0,2).map(part=>part[0]||'').join('').toUpperCase();

export function ownerButton(entry,agents,esc) {
  const selected = agents.find(agent=>agent.id===entry.lead.prephubAgentId && agent.active);
  const owner = selected?.name || (entry.buyer?.owner !== 'Unassigned' && entry.buyer?.owner!=='—' ? entry.buyer?.owner : '');
  return `<button class="ph-assign" type="button" data-assign="${esc(entry.lead.id)}" aria-label="${esc(owner ? 'Change owner '+owner : 'Assign '+entry.lead.name)}">
    <span class="${owner?'ph-initials':''}">${owner?esc(initials(owner)):'+'}</span>${owner?'<span class="ph-owner-name">'+esc(owner)+'</span>':'Assign'}</button>`;
}

export function mountAgentDialogs(root,{escape:esc,show,dialog,saveAgent,assignAgent,install}) {
  let agents = [];
  function owner(entry) {
    if (!entry) return;
    const ownerId=entry.lead.prephubAgentId;
    const choices=agents.filter(agent=>agent.active);
    show('var(--navy)',`<small>${esc(entry.lead.name)}</small><h3 id="ph-dialog-title">Assign owner</h3>
      <div class="ph-agent-choices">${choices.length?choices.map(agent=>`<button type="button" data-agent-choice="${agent.id}" aria-pressed="${agent.id===ownerId}">
        <span class="ph-initials">${esc(initials(agent.name))}</span>${esc(agent.name)}${agent.id===ownerId?' ✓':''}</button>`).join(''):'<p>No agents added.</p>'}
        <button type="button" data-agents>Manage agents</button>
        ${ownerId || (entry.buyer?.owner && entry.buyer.owner!=='Unassigned' && entry.buyer.owner!=='—')?'<button type="button" data-unassign>Remove owner</button>':''}</div>
      <p class="ph-error" data-agent-status role="status"></p>`,true);
    dialog.querySelector('.ph-agent-choices').addEventListener('click',async event=>{
      const button=event.target.closest('[data-agent-choice],[data-unassign]');
      if (!button || button.closest('.ph-agent-choices').getAttribute('aria-busy')==='true') return;
      button.closest('.ph-agent-choices').setAttribute('aria-busy','true');
      const feedback=dialog.querySelector('[data-agent-status]');
      try {
        const result=await assignAgent(entry,button.dataset.agentChoice||null);
        feedback.textContent=result;
        for(const selector of dialog.querySelectorAll('[data-agent-choice]')) {
          selector.setAttribute('aria-pressed',String(selector===button));
          selector.textContent=selector.textContent.replace(/ ✓$/,'');
          if(selector===button)selector.append(' ✓');
        }
      } catch(error) {feedback.textContent=error.message;}
      finally {button.closest('.ph-agent-choices')?.removeAttribute('aria-busy');}
    });
  }

  function agentPanel(id) {
    const item=agents.find(agent=>agent.id===id);
    show('var(--navy)',`<h3 id="ph-dialog-title">Agents</h3><div class="ph-agent-list">
      ${agents.filter(agent=>agent.active).map(agent=>`<article><div><strong>${esc(agent.name)}</strong><small>${esc(agent.phone)} · ${esc(agent.email)}</small></div>
      <button type="button" data-edit-agent="${agent.id}">Edit</button></article>`).join('') || '<p>No agents added.</p>'}</div>
      <form class="ph-agent-form"><h4>${item?'Edit agent':'Add agent'}</h4>
        <label>Name<input name="name" required maxlength="100" value="${esc(item?.name)}"></label>
        <label>Phone<input name="phone" type="tel" required value="${esc(item?.phone)}"></label>
        <label>Email<input name="email" type="email" required maxlength="254" value="${esc(item?.email)}"></label>
        <div><button type="submit">Save agent</button>${item?'<button type="button" data-remove-agent>Remove agent</button>':''}</div>
        <p class="ph-error" data-agent-status role="status"></p></form>`);
    const form=dialog.querySelector('form');
    const save=async remove=>{
      if(form.getAttribute('aria-busy')==='true')return;
      form.setAttribute('aria-busy','true');
      const feedback=form.querySelector('[data-agent-status]');
      try {
        const values=new FormData(form);
        const digits=String(values.get('phone')).replace(/[^\d]/g,'');
        const phone='+'+(digits.length===10?'1'+digits:digits);
        if(!remove&&!/^\+1[2-9]\d{9}$/.test(phone))throw Error('Enter a valid US phone number.');
        const data=remove?{active:false}:{name:String(values.get('name')).trim(),phone,email:String(values.get('email')).trim()};
        agents=await saveAgent(item?.id||null,data);
        agentPanel();
        dialog.querySelector('[data-agent-status]').textContent=remove?'Agent removed.':'Agent saved.';
      }catch(error){feedback.textContent=error.message;}
      finally{form.removeAttribute('aria-busy');}
    };
    form.onsubmit=event=>{event.preventDefault();void save(false);};
    dialog.querySelector('[data-remove-agent]')?.addEventListener('click',()=>void save(true));
  }

  function installPanel() {
    show('var(--navy)',`<h3 id="ph-dialog-title">Add PrepHub to Home Screen</h3>
      <p><strong>iPhone</strong> — In Safari, tap Share, then Add to Home Screen.</p>
      <p><strong>Android</strong> — In Chrome, open the browser menu and select Add to Home screen or Install app.</p>
      <button class="ph-install-action" type="button" data-install-now>Install app</button>
      <p class="ph-error" data-install-status role="status"></p>`);
    dialog.querySelector('[data-install-now]').onclick=async()=>{
      const available=await install?.();
      if(!available)dialog.querySelector('[data-install-status]').textContent='Use the browser menu for your device, as described above.';
    };
  }

  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-agents],[data-edit-agent],[data-install-help]');
    if (!button) return;
    if (button.matches('[data-install-help]')) installPanel();
    else agentPanel(button.dataset.editAgent);
  });
  return {owner,setAgents:value=>{agents=value;}};
}
