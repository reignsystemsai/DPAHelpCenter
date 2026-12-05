(()=>{
  'use strict';
  const dialog=document.createElement('dialog');
  dialog.className='call-history daisy-practice';
  dialog.innerHTML=`<header><div><h2>Daisy practice</h2><small>TEST · Text only</small></div>
    <button type="button" data-close aria-label="Close practice">×</button></header>
    <div style="padding:18px;display:grid;gap:12px">
      <form data-start style="display:flex;flex-wrap:wrap;align-items:end;gap:10px">
        <label>Mode <select name="mode"><option value="inbound">Inbound</option><option value="outbound">Outbound</option></select></label>
        <label>State <select name="state"><option value="">Unknown</option><option value="FL">Florida</option><option value="GA">Georgia</option></select></label>
        <label data-outbound hidden>Script <select name="script_id"><option value="">Choose script</option></select></label>
        <label data-outbound hidden>Test lead <select name="lead_id"><option value="">Use a fake lead</option></select></label>
        <label data-fake hidden>Fake first name <input name="first_name" maxlength="40" value="Avery"></label>
        <label data-fake hidden>Readiness <input name="score" type="number" min="0" max="100" placeholder="0–100" style="width:85px"></label>
        <label data-fake hidden>Next section <select name="fake_section"><option value="">Unspecified</option><option value="taxes">Taxes</option><option value="credit">Credit</option></select></label>
        <label data-fake hidden>Application stage <select name="fake_stage"><option value="">Not started</option><option value="started">Started · Doug not connected</option><option value="connected">Started · Doug connected</option></select></label>
        <button class="primary" type="submit">Start test</button>
      </form>
      <div style="display:flex;align-items:center;gap:8px">
        <label>Saved tests <select data-history><option value="">Choose a transcript</option></select></label>
        <button class="secondary" type="button" data-open-test>Open</button>
      </div>
      <p data-status role="status" style="margin:0"></p>
      <section data-chat hidden>
        <h3 data-label></h3>
        <div data-messages role="log" aria-label="Test transcript" style="display:grid;gap:12px;max-height:330px;overflow:auto;padding:12px;border:1px solid #d7deed"></div>
        <form data-send style="display:flex;gap:8px;margin-top:12px">
          <input name="message" aria-label="Type as the caller" placeholder="Type as the caller" maxlength="1600" required style="flex:1;min-width:0">
          <button class="primary" type="submit">Send</button>
        </form>
        <form data-notes style="display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin-top:12px">
          <label>Result <select name="verdict"><option value="pending">Pending</option><option value="pass">Pass</option><option value="fail">Fail</option></select></label>
          <label style="flex:1">Notes <input name="notes" maxlength="1600" style="width:100%"></label>
          <button class="secondary" type="submit">Save notes</button>
        </form>
        <div data-owner-controls hidden style="padding-top:12px">
          <button type="button" class="secondary" data-owner-call>Call approved owner test line</button>
          <button type="button" class="secondary" data-owner-status>Check owner test call</button>
          <pre data-owner-transcript style="white-space:pre-wrap"></pre>
        </div>
      </section>
    </div>`;
  document.body.append(dialog);
  const q=selector=>dialog.querySelector(selector);
  const start=q('[data-start]'),send=q('[data-send]'),notes=q('[data-notes]'),history=q('[data-history]'),status=q('[data-status]');
  let current=null,busy=false,starting=false,generation=0;
  const timestamp=value=>new Date(value).toLocaleString('en-US',{timeZone:'America/New_York',dateStyle:'short',timeStyle:'short'});
  const option=(target,value,label)=>target.add(new Option(label,value));
  const fill=(target,items)=>{while(target.options.length>1)target.remove(1);for(const [value,label]of items)option(target,value,label);};
  const controls=()=>{
    const outbound=start.elements.mode.value==='outbound';
    for(const item of dialog.querySelectorAll('[data-outbound]'))item.hidden=!outbound;
    for(const item of dialog.querySelectorAll('[data-fake]'))item.hidden=!outbound||!!start.elements.lead_id.value;
    start.elements.script_id.required=outbound;
  };
  const api=async body=>{
    const r=await supabaseClient.functions.invoke('daisy-practice',{body});
    if(r.error||!r.data?.ok){
      let message=r.data?.error;
      if(!message&&r.error?.context?.json)try{message=(await r.error.context.json()).error;}catch{}
      throw Error(message||'Daisy practice is unavailable.');
    }
    return r.data;
  };
  const task=async (button,work)=>{
    if(busy||starting)return;
    const epoch=generation;
    busy=true;button.disabled=true;status.textContent='Working…';
    try{await work(epoch);if(epoch===generation)status.textContent='';}
    catch(error){if(epoch===generation)status.textContent=error.message;}
    finally{button.disabled=false;busy=false;}
  };
  const remember=session=>{
    if(![...history.options].some(item=>item.value===session.id))option(history,session.id,timestamp(session.created_at)+' · '+session.label);
    history.value=session.id;
  };
  function show(session){
    if(!session)throw Error('Could not open the test transcript.');
    current=session;remember(session);q('[data-chat]').hidden=false;
    q('[data-label]').textContent='TEST · '+session.label;
    const messages=q('[data-messages]');
    messages.replaceChildren();
    for(const turn of session.turns){
      const card=document.createElement('article'),who=document.createElement('strong'),body=document.createElement('div');
      who.textContent=turn.role==='user'?'Caller':'Daisy';
      body.textContent=turn.text;card.append(who,body);
      for(const action of turn.actions||[]){
        const entry=document.createElement('small');entry.style.display='block';entry.textContent='TEST · '+action;card.append(entry);
      }
      messages.append(card);
    }
    messages.scrollTop=messages.scrollHeight;
    notes.elements.verdict.value=session.verdict;notes.elements.notes.value=session.notes;
    send.hidden=session.ended;
    q('[data-owner-controls]').hidden=!session.owner_test_candidate;
    q('[data-owner-call]').disabled=session.verdict!=='pass';
    q('[data-owner-transcript]').textContent='';
  }
  start.elements.mode.onchange=controls;
  start.elements.lead_id.onchange=controls;
  start.onsubmit=async event=>{
    event.preventDefault();
    if(starting)return;
    const button=start.querySelector('button[type=submit]'),data=Object.fromEntries(new FormData(start));
    const previousId=current?.id,epoch=++generation;
    starting=true;button.disabled=true;current=null;
    history.value='';send.reset();notes.reset();
    q('[data-messages]').replaceChildren();q('[data-chat]').hidden=true;
    status.textContent='Starting a fresh test…';
    if(data.mode==='inbound'){delete data.script_id;delete data.lead_id;}
    try{
      const {session}=await api({operation:'start',...data});
      if(epoch!==generation)return;
      if(!session?.id||session.id===previousId)throw Error('Could not start a fresh test.');
      show(session);
      status.textContent='';
      if(dialog.open)send.elements.message.focus();
    }catch(error){if(epoch===generation)status.textContent=error.message;}
    finally{starting=false;button.disabled=false;}
  };
  send.onsubmit=event=>{
    event.preventDefault();
    const input=send.elements.message,value=input.value.trim(),id=current?.id;
    if(!value||!id)return;
    void task(event.submitter,async epoch=>{
      const {session}=await api({operation:'turn',id,message:value});
      if(epoch!==generation||current?.id!==id)return;
      show(session);
      input.value='';if(!send.hidden)input.focus();
    });
  };
  notes.onsubmit=event=>{
    event.preventDefault();
    const id=current?.id;
    if(!id)return;
    void task(event.submitter,async epoch=>{
      const {session}=await api({operation:'notes',id,...Object.fromEntries(new FormData(notes))});
      if(epoch===generation&&current?.id===id)show(session);
    });
  };
  q('[data-open-test]').onclick=event=>{
    const id=history.value;
    if(id)void task(event.currentTarget,async epoch=>{
      const {session}=await api({operation:'session',id});
      if(epoch===generation){send.reset();show(session);}
    });
  };
  q('[data-owner-call]').onclick=event=>{
    if(!current||!window.confirm('Call only the approved owner test line now?'))return;
    void task(event.currentTarget,async()=>{
      const result=await api({operation:'start_owner_call',id:current.id,confirmation:'Call only the approved owner test line'});
      q('[data-owner-transcript]').textContent='Owner test call: '+result.call.status;
    });
  };
  q('[data-owner-status]').onclick=event=>{
    if(!current)return;
    void task(event.currentTarget,async()=>{
      const {call}=await api({operation:'owner_call_status',id:current.id});
      const turns=(call?.result?.transcript||[]).map(turn=>(turn.role==='client'?'Caller: ':'Daisy: ')+turn.text);
      q('[data-owner-transcript]').textContent=call?['Owner test call: '+(call.result?.call_status||call.status),...turns].join('\n'):'No owner test call for this rehearsal.';
    });
  };
  q('[data-close]').onclick=()=>dialog.close();
  async function open(){
    if(!dialog.open)dialog.showModal();
    controls();
    try{
      status.textContent='Loading tests…';
      const result=await api({operation:'config'});
      fill(history,result.sessions.map(s=>[s.id,timestamp(s.created_at)+' · '+s.label+' · '+s.verdict]));
      if(current)remember(current);
      fill(start.elements.script_id,result.scripts.map(s=>[s.id,'#'+s.script_number+' · '+s.title+' (v'+s.version+')']));
      const preferred=result.scripts.find(s=>s.script_number===63)||result.scripts.find(s=>s.script_number===40);
      if(preferred)start.elements.script_id.value=preferred.id;
      fill(start.elements.lead_id,result.leads.map(l=>[l.lead_id,l.first_name+' · '+l.lead_id]));
      status.textContent='';
    }catch(error){status.textContent=error.message;}
  }
  window.DaisyTextPractice={open};
  let linked=false;
  function deepLink(){
    if(!linked&&location.hash==='#daisy-practice'&&typeof managerSession!=='undefined'&&managerSession){
      linked=true;void open();
    }
  }
  window.addEventListener('hashchange',()=>{linked=false;deepLink();});
  const timer=setInterval(()=>{deepLink();if(linked)clearInterval(timer);},500);
})();
