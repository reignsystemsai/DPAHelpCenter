// Turns My PREPHUB into six steps: the goal, each step's instructions, and the document and savings checklists.
(()=>{
const root=document.getElementById('homebuyer-credit-staging'),q=s=>root.querySelector(s);
const VIEWS=['credit','income','employment','taxes','documents','savings'],SCORED=VIEWS.slice(0,4);
const year=window.PrepHubFileModel.taxYear();
const STEPS=[
 ['Credit','Show us a score of 600 or higher.','Enter your middle credit score. At 600 or higher, this step is done. A 640 opens more programs.'],
 ['Income & debt','See what monthly payment fits you.','Enter what you earn and what you pay each month. When your bills and new house payment fit, this step is done.'],
 ['Work history','List where you worked the last two years.','Add each job from the last two years. When all 24 months are filled in, this step is done.'],
 ['Taxes','Tell us which years you filed.','Check off the years you filed. When '+(year-1)+' and '+year+' are filed, this step is done.'],
 ['Documents','Upload the papers your lender will ask for.','Add a file or a clear phone photo. Each paper checks itself off.'],
 ['Savings & fees','Show us you have the money to make an offer.','Check off what you have saved. A gift can count for your deposit.']];
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let demo=null,server=null,upload={},timer;
function real(){
 const docs=window.PrepHubFileDocs?.context()||{people:[],files:[]},checks=window.PrepHubSectionSave?.readFile?.()||{};
 const report=server?.items?.find(i=>i.k==='rep');
 return {scores:window.PrepHubReadinessScores||{},sent:checks.sent?.at||'',...window.PrepHubFileModel.file({people:docs.people,files:docs.files,checks,report})};
}
const view=()=>demo||real(),part=(v,s)=>v.items.filter(i=>i.step===s);
const complete=(v,i)=>i<4?Number(v.scores[VIEWS[i]])===25:part(v,i+1).every(x=>x.done);
const next=v=>[0,1,2,3,4,5].find(i=>!complete(v,i));
const tally=(v,s)=>part(v,s).filter(x=>x.done).length+' of '+part(v,s).length;
const top=document.createElement('div'),list=document.createElement('div'),overview=q('[data-panel="overview"]'),intro=q('[data-panel="overview"] .intro'),application=q('#prep-application-entry')?.parentElement;
top.className=list.className='sx';top.id='steps-top';list.id='steps-list';
['.score','.hero','.prep-areas'].forEach(s=>[...overview.children].find(e=>e.matches(s))?.classList.add('steps-hide'));
intro.after(top);top.after(list);if(application)top.after(application);
const button=(label,cls)=>{const b=document.createElement('button');b.type='button';b.className='sx-btn '+cls;b.textContent=label;return b;};
const tourButton=button('▶ Take the tour','steps-tour');tourButton.onclick=()=>window.PrepHubTour?.start('home');intro.after(tourButton);
function row(v,i){
 const done=complete(v,i),now=next(v)===i;
 return `<button type="button" class="sx-go" data-step-go="${i}"><span class="s">Step ${i+1}</span><span class="w"><small>${STEPS[i][0]}</small>${STEPS[i][1]}</span><span class="r ${done?'d':now?'n':''}">${done?(i<4?'✓ 25%':'✓ Done'):i<4?(now?'Start · +25%':'+25%'):tally(v,i+1)}</span></button>`;
}
function message(v,p,n){
 if(n===undefined)return v.sent?['You’re Lender Ready. Your file is sent.','Your file is ready for a DPA specialist to review. Then a lender qualifies you and matches you to a program.']:['You did it. You’re Lender Ready.','Your 100%, your documents and your savings are all in. Send your file, and a lender qualifies you and matches you to a program.'];
 if(p===100)return ['You’re ready to be matched.','Next, your documents and your fees. Then a lender qualifies you and matches you to a program.'];
 return {75:['You’re close. One step to 100%.','Finish this one and you’re ready to be matched.'],50:['You’re halfway there.','Two more steps and you’re ready to be matched.'],25:['You’ve started. Keep going.','Three more steps and you’re ready to be matched.']}[p]||['This isn’t a no. This is your starting line.','Start with Step 1. We’ll show you what to do on every page.'];
}
// The finish line: everything is in, so the client sends the file.
const finish=v=>v.sent?`<span class="sx-sent">✓ File sent</span>${v.wire?'':'<button type="button" class="sx-btn" data-step-go="5">Wire sent? Add your statement</button>'}`:'<button type="button" class="sx-btn go" data-send>I’m Lender Ready. Send my file</button>';
function drawHome(v){
 const p=SCORED.filter((_,i)=>complete(v,i)).length*25,n=next(v),m=message(v,p,n);
 top.innerHTML=`<div class="lab">How PREPHUB works</div><h2>We have one job: get you ready to be matched.</h2><p>Four steps, worth 25% each. Finish them and you’re at 100%, ready to be matched. Then add your documents and your fees, and you’re <b>Lender Ready</b>. A lender qualifies you and matches you to a program based on everything you uploaded and told us.</p><p style="margin-top:12px">What you’re working toward: your first home, with up to $35,000 toward your down payment / closing costs if you qualify.</p>
 <div class="sx-goal"><div class="sx-top"><div class="sx-num ${p===100?'g':''}">${p}%</div><div class="sx-msg">${m[0]}<small>${m[1]}</small></div>${n===undefined?finish(v):`<button type="button" class="sx-btn red" data-step-go="${n}">${p===0&&n===0?'Start':'Go to'} Step ${n+1}</button>`}</div><div class="sx-trk">${STEPS.map((_,i)=>`<i class="${i>3?'x ':''}${i<4?(p>i*25?'on':''):complete(v,i)?'on':''}"></i>`).join('')}<i class="${n===undefined?'on':''}"></i></div><div class="sx-tl"><span>25%</span><span>50%</span><span>75%</span><span>100%</span><span>+ Docs</span><span>+ Fees</span><span class="${n===undefined?'g':''}"><b>Lender Ready</b></span></div><p class="sx-disc"><b>Good to know:</b> ${n===undefined?'Lender Ready means your file is ready for review. It isn’t an approval.':'100% means your steps are done and you’re ready to be matched. It doesn’t mean you’re qualified yet.'} Your lender makes that decision.</p></div>`;
 list.innerHTML=`<div class="sx-part"><div class="lab">Steps 1 to 4</div><h2>Get ready to be matched.</h2>${[0,1,2,3].map(i=>row(v,i)).join('')}</div><div class="sx-part"><div class="lab">Steps 5 and 6</div><h2>Then get Lender Ready.</h2><p style="margin-bottom:16px">A lender uses these to qualify you and match you to a program. Without your papers and your deposit, we can’t take a home off the market for you.</p>${[4,5].map(i=>row(v,i)).join('')}</div>`;
}
const tick=i=>`<span class="sx-tick ${i.done?'on':''}" aria-hidden="true">${i.done?'✓':''}</span>`;
function documents(v){
 const items=part(v,5);
 return `<h2 style="font-size:24px">${tally(v,5)} papers in</h2><p class="sx-disc up"><b>Good to know:</b> These are the papers we start with. Your lender may ask for more.</p>${items.map(i=>`<div class="sx-item" data-item="${i.k}">${tick(i)}<span class="q">${i.label}${i.stale?'<small class="red">It’s time for new ones. Add your most recent.</small>':i.done?`<small>${i.note&&i.k!=="rep"?esc(i.note):'We have it.'}</small>`:i.hint?`<small>${i.hint}</small>`:''}</span>${i.done?'':`<button type="button" class="sx-btn" data-add="${i.go}" aria-label="Add ${esc(i.label)}">Add</button>`}</div>`).join('')}<div class="sx-back">Pay stubs are good for 30 days. If yours get older than that, we’ll ask for new ones here.</div>`;
}
const amount={escrow:()=>q('#sf-deposit')?.textContent,appraisal:()=>'$600',inspection:()=>'$400',cushion:()=>q('#sf-cushion-total')?.textContent};
function paper(key,label,has){const u=upload[key]||{};return `<div>${has?'<b>✓ We have it</b> ':''}<button type="button" class="sx-btn ${has?'':'red'}" data-paper="${key}" ${u.busy?'disabled':''}>${u.busy?'Uploading…':has?'Replace or add a page':'Upload '+label}</button>${u.error?`<span class="sx-err" role="alert">${esc(u.error)}</span>`:''}</div>`;}
function savings(v){
 const by=Object.fromEntries(part(v,6).map(i=>[i.k,i]));
 const check=i=>`<label class="sx-item" data-item="${i.k}"><input type="checkbox" data-check-off="${i.k}" ${i.done?'checked':''}><span class="q">${i.label}<small>${i.hint}</small></span><span>${esc(amount[i.k]()||'')}</span></label>`;
 const source=!by.escrow.done?'':`<div class="sx-sub">Where is the deposit coming from?<br><button type="button" class="sx-btn ${v.src==='mine'?'sel':''}" data-source="mine">My bank</button><button type="button" class="sx-btn ${v.src==='gift'?'sel':''}" data-source="gift">A gift</button>${v.src==='mine'?(v.bankDone?'<div><b>✓ Your bank statements from Step 5 show it.</b></div>':`<div>Upload a recent bank statement showing the money. Include every page.</div>${paper('deposit:0','my bank statement',v.deposit)}`):''}${v.src==='gift'?`<ol><li>A signed gift letter: the giver’s name, how they’re related to you, the amount, and that you don’t have to pay it back.${paper('gift:0','gift letter',v.gifts(1))}</li><li>The giver’s bank statement showing they have the money.${paper('gift:1','giver’s statement',v.gifts(2))}</li><li>Proof the money was sent to you.${paper('gift:2','proof of transfer',v.gifts(3))}</li></ol><small>Talk to us before any money moves. Your loan program sets the final gift rules.</small>`:''}${v.src?`<div class="sx-wire" data-item="wire"><b>After your wire is sent</b><br>Upload the bank statement that shows where the wire came from${v.src==='gift'?', yours or the giver’s':''}. Include every page.${paper('deposit:1','wire statement',v.wire)}<small>This comes after your offer is accepted. It doesn’t hold up Lender Ready.</small></div>`:''}</div>`;
 return `${fha()}<h2 style="font-size:24px">${tally(v,6)} checked off</h2><p class="sx-disc up"><b>Good to know:</b> This is a bare minimum example. Your numbers will vary based on your lender’s approval and your real estate contract negotiations.</p>${check(by.escrow)}${source}<div class="sx-item" data-item="proof">${tick(by.proof)}<span class="q">Deposit proof<small>${by.proof.done?'We have it.':'Checks itself off when your deposit papers are in.'}</small></span></div>${['appraisal','inspection','cushion'].map(k=>check(by[k])).join('')}<div class="sx-back">${window.PrepHubFha?'This money may be a gift. Your down payment goes toward your home, so it doesn’t come back at closing.':'This money may be a gift. Depending on how your contract is negotiated, you could get all, some or none of it back at closing. It’s not guaranteed, so plan as if you won’t.'}</div>`;
}
// FHA buyers (580 to 599): 3.5% down, appraisal and inspection are theirs. Closing costs may be the seller's.
const usd=n=>'$'+Math.round(n).toLocaleString('en-US');
function fha(){
 if(!window.PrepHubFha)return '';const p=Number(String(document.getElementById('sf-price')?.value||'').replace(/[$,\s]/g,''))||0;if(!p)return '';
 const line=(name,hint,cost)=>`<div class="sx-item"><span class="q">${name}<small>${hint}</small></span><span>${cost}</span></div>`;
 return `<div class="sx-fha"><h2 style="font-size:24px">Your FHA loan: what to plan for</h2><p class="sx-disc up"><b>Example on a ${usd(p)} home.</b> This is a bare minimum example. Your numbers will vary based on your lender’s approval and your real estate contract negotiations.</p>${line('Down payment, 3.5%','It may be a gift. Your escrow deposit counts toward it. You won’t get it back at closing, because it goes toward your home.',usd(p*.035))}${line('Appraisal and inspection','You pay for these before closing.','$1,000')}${line('<b>Have at least</b>','Your down payment, appraisal and inspection.','<b>'+usd(p*.035+1000)+'</b>')}${line('Closing costs, about 3.5% to 4%','The seller may cover them, depending on how your contract is negotiated. If not, you’d need this too.',usd(p*.035)+' to '+usd(p*.04))}</div>`;
}
const heads={};
function head(i){
 const panel=q(`[data-panel="${VIEWS[i]}"]`);if(!panel)return null;
 if(!heads[i]){const h=document.createElement('div');h.className='sx';h.dataset.head=i;panel.prepend(h);heads[i]=h;
  if(i===5){const fold=document.createElement('details');fold.className='sx-fold';fold.innerHTML='<summary>See the numbers for a different home price</summary>';[...panel.children].filter(e=>e!==h).forEach(e=>{if(e.matches('.sf-layout'))fold.append(e);else e.classList.add('steps-hide');});panel.append(fold);}
  if(i===0){const rent=panel.querySelector('.cp-head');if(rent){const fold=document.createElement('details');fold.className='sx-fold';fold.innerHTML='<summary>What is renting costing you?</summary>';rent.before(fold);const line=fold.previousElementSibling;if(line?.classList.contains('eyebrow'))fold.append(line);fold.append(rent);}}}
 return heads[i];
}
function drawStep(v,i){
 const h=head(i);if(!h)return;const done=complete(v,i),s=STEPS[i];
 h.innerHTML=`<div class="sx-hdr"><div class="sx-title"><div><div class="S" role="heading" aria-level="1">Step ${i+1}</div><div class="N">${s[0]}${done?' · <b>✓ Done</b>':i<4?' · worth 25%':''}</div></div><button type="button" class="sx-btn" data-tour="${i}" aria-label="Watch how to do Step ${i+1}">▶ Watch how</button></div><p>${s[2]}</p>${done&&i<5?`<button type="button" class="sx-btn red" data-step-go="${i+1}">Next: Step ${i+2}</button>`:''}${i===5&&next(v)===undefined?finish(v):''}</div>${i===4?documents(v):i===5?savings(v):''}`;
}
function drawMenu(v){
 VIEWS.forEach((name,i)=>{const b=q(`.navbtn[data-view="${name}"]`);if(!b)return;
  if(!b.dataset.step){b.dataset.step=i+1;b.querySelector('.prep-score-badge')?.classList.add('steps-hide');const n=document.createElement('span'),t=document.createElement('span');n.className='sx-n';n.textContent='Step '+(i+1);t.className='sx-b';b.prepend(n,t);}
  const done=complete(v,i),t=b.querySelector('.sx-b'),text=done?(i<4?'✓ 25%':'✓'):i<4?'+25%':tally(v,i+1).replace(' of ','/');t.classList.toggle('d',done);if(t.textContent!==text)t.textContent=text;
  const option=q(`#prep-department option[value="${name}"]`);if(option)option.textContent='Step '+(i+1)+' · '+STEPS[i][0]+(done?' ✓':'');});
 const total=SCORED.filter((_,i)=>complete(v,i)).length*25,home=q('#prep-department option[value="overview"]'),badge=q('[data-prep-score="overview"]');if(home)home.textContent='My PREPHUB · '+total+'%';if(badge)badge.textContent=total+'%';
}
function draw(){const v=view(),focus=document.activeElement?.closest?.('.sx')&&[...document.activeElement.attributes].find(a=>/^data-(check-off|source|paper|add|step-go|tour)$/.test(a.name));drawHome(v);STEPS.forEach((_,i)=>drawStep(v,i));drawMenu(v);if(focus&&!demo)root.querySelector(`.sx [${focus.name}="${CSS.escape(focus.value)}"]`)?.focus({preventScroll:true});}
async function refresh(){
 try{const client=window.PrepHubAccount,session=(await client?.auth.getSession())?.data?.session;if(!session)return;const r=await client.rpc('prephub_my_file',{p_lead:window.PrepHubLeadCode||null});if(!r.error){server=r.data;draw();}}catch{/* the page still works from what is saved here */}
}
const later=()=>{clearTimeout(timer);timer=setTimeout(refresh,1500);};
const show=i=>{window.PrepHubView.show(i==='home'?'overview':VIEWS[i]);scrollTo(0,0);};
function save(change){const checks={...window.PrepHubSectionSave.readFile()};change(checks);window.PrepHubSectionSave.writeFile(checks);draw();later();}
async function send(key){
 const [category,index]=key.split(':'),input=document.createElement('input');input.type='file';input.accept='.pdf,.jpg,.jpeg,.png';input.multiple=true;
 input.onchange=async()=>{if(!input.files.length)return;upload[key]={busy:true};draw();try{await window.PrepHubFileDocs.upload(category,Number(index),[...input.files]);upload[key]={};}catch(error){upload[key]={error:error.message};}draw();later();};
 input.click();
}
root.addEventListener('click',event=>{
 const b=event.target.closest('.sx button');if(!b||demo)return;const d=b.dataset;
 if(d.stepGo!==undefined)show(d.stepGo==='home'?'home':Number(d.stepGo));
 else if(d.tour!==undefined)window.PrepHubTour?.start(Number(d.tour));
 else if(d.send!==undefined){save(c=>{c.sent={at:new Date().toISOString()};});show('home');}
 else if(d.source)save(c=>{c.escrow={...c.escrow,src:d.source};});
 else if(d.paper)send(d.paper);
 else if(d.add==='report'){show(0);const r=q('[data-workbook="reports"]');if(r?.getAttribute('aria-expanded')==='false')r.click();r?.scrollIntoView({block:'center'});}
 else if(d.add){const card=q(`[data-dw-category="${d.add}"]`);if(card){if(card.tagName==='DETAILS')card.open=true;card.scrollIntoView({block:'start'});card.querySelector('input[type=file]')?.focus({preventScroll:true});}}
});
root.addEventListener('change',event=>{const k=event.target.dataset?.checkOff;if(!k||demo)return;const on=event.target.checked;save(c=>{if(on)c[k]={...c[k],at:new Date().toISOString()};else delete c[k];});});
for(const name of ['prephub-scores','prephub-documents-updated','prephub-workbook-loaded','prephub-credit-workbook-saved'])window.addEventListener(name,()=>{if(!demo)draw();if(name==='prephub-workbook-loaded')refresh();else if(name!=='prephub-scores')later();});
// The account can open before or after this script. Ask until the saved file answers.
let asks=0;const boot=async()=>{if(server||asks++>40)return;await refresh();if(!server)setTimeout(boot,asks<10?500:3000);};boot();
window.PrepHubSteps={VIEWS,show,draw,real,setDemo(v){demo=v;draw();},demo:()=>demo};
draw();
})();
