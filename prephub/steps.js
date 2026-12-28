// Turns My PREPHUB into six steps: the goal, each step's instructions, and the document and savings checklists.
(()=>{
const root=document.getElementById('homebuyer-credit-staging'),q=s=>root.querySelector(s);
const VIEWS=['credit','income','employment','taxes','documents','savings'],SCORED=VIEWS.slice(0,4);
const year=window.PrepHubFileModel.taxYear();
const STEPS=[
 ['Credit','Show us a score of 640 or higher.','Enter your middle credit score. Lenders pull three scores and use the one in the middle. Under 640? Follow the plan on this page to work on it.','Your score is 640 or higher.'],
 ['Income & debt','See what monthly payment fits you.','Enter what you earn and the bills you pay each month. The calculator does the math for you.','The page says your bills and new house payment fit your income.'],
 ['Work history','List where you worked the last two years.','Add each job. If there was a gap, tell us what happened in your own words.','All 24 months are filled in.'],
 ['Taxes','Tell us which years you filed.','Check the tax years you filed. Didn’t file? Tap “Help me file my taxes.”','Your '+(year-1)+' and '+year+' returns are filed.'],
 ['Documents','Upload the papers your lender will ask for.','Upload a file or a clear phone photo. Each item checks itself off.','Every paper on the list is in.'],
 ['Savings & fees','Show us you have the money to make an offer.','Check off what you have saved. A gift can count for your deposit.','Every item is checked.']];
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let demo=null,server=null,upload={},timer;
function real(){
 const docs=window.PrepHubFileDocs?.context()||{people:[],files:[]},checks=window.PrepHubSectionSave?.readFile?.()||{};
 const report=server?.items?.find(i=>i.k==='rep');
 return {scores:window.PrepHubReadinessScores||{},...window.PrepHubFileModel.file({people:docs.people,files:docs.files,checks,report})};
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
 if(n===undefined)return ['You did it. Your file is complete.','Doug reviews your file next and matches you with programs.'];
 if(p===100)return ['You’re DPA Ready. Now let’s finish your file.','Your documents and your savings come next. Then Doug can go to work for you.'];
 return {75:['You’re close. One step to 100%.','Finish this one and you’re DPA Ready.'],50:['You’re halfway there.','Two more steps get you to 100%.'],25:['You’ve started. Keep going.','Three more steps get you to 100%.']}[p]||['This isn’t a no. This is your starting line.','Start with Step 1. We’ll show you what to do on every page.'];
}
function drawHome(v){
 const p=SCORED.filter((_,i)=>complete(v,i)).length*25,n=next(v),m=message(v,p,n);
 top.innerHTML=`<div class="lab">How PREPHUB works</div><h2>We have one job: get you to 100%.</h2><p>At 100%, your credit, income, work history and taxes meet the marks we look for. You get there in four steps, and each one is worth 25%. Then two more steps finish your file.</p><p style="margin-top:12px">What you’re working toward: your first home, with up to $35,000 toward your down payment / closing costs if you qualify.</p>
 <div class="sx-goal"><div class="sx-top"><div class="sx-num ${p===100?'g':''}">${p}%</div><div class="sx-msg">${m[0]}<small>${m[1]}</small></div>${n===undefined?'':`<button type="button" class="sx-btn red" data-step-go="${n}">${p===0&&n===0?'Start':'Go to'} Step ${n+1}</button>`}</div><div class="sx-trk">${STEPS.map((_,i)=>`<i class="${i>3?'x ':''}${i<4?(p>i*25?'on':''):complete(v,i)?'on':''}"></i>`).join('')}</div><div class="sx-tl"><span>25%</span><span>50%</span><span>75%</span><span>100%</span><span>+ Docs</span><span>+ Fees</span></div><p class="sx-disc"><b>Good to know:</b> 100% means you’re ready to start the qualification process. It doesn’t mean you’re qualified yet. Your lender makes that decision.</p></div>`;
 list.innerHTML=`<div class="sx-part"><div class="lab">Steps 1 to 4</div><h2>Get to 100% DPA Ready.</h2>${[0,1,2,3].map(i=>row(v,i)).join('')}</div><div class="sx-part"><div class="lab">Steps 5 and 6</div><h2>Then add your documents &amp; fees.</h2><p style="margin-bottom:16px">This is what lets us move. Without your papers and your deposit, we can’t take a home off the market for you.</p>${[4,5].map(i=>row(v,i)).join('')}</div>`;
}
const tick=i=>`<span class="sx-tick ${i.done?'on':''}" aria-hidden="true">${i.done?'✓':''}</span>`;
function documents(v){
 const items=part(v,5);
 return `<h2 style="font-size:24px">${tally(v,5)} papers in</h2><p class="sx-disc up"><b>Good to know:</b> These are the papers we start with. Your lender may ask for more.</p>${items.map(i=>`<div class="sx-item" data-item="${i.k}">${tick(i)}<span class="q">${i.label}${i.stale?'<small class="red">It’s time for new ones. Add your most recent.</small>':i.done?`<small>${i.note?esc(i.note):'We have it.'}</small>`:i.hint?`<small>${i.hint}</small>`:''}</span>${i.done?'':`<button type="button" class="sx-btn" data-add="${i.go}" aria-label="Add ${esc(i.label)}">Add</button>`}</div>`).join('')}<div class="sx-back">Pay stubs are good for 30 days. If yours get older than that, we’ll ask for new ones here.</div>`;
}
const amount={escrow:()=>q('#sf-deposit')?.textContent,appraisal:()=>'$600',inspection:()=>'$400',cushion:()=>q('#sf-cushion-total')?.textContent};
function paper(key,label,has){const u=upload[key]||{};return `<div>${has?'<b>✓ We have it</b> ':''}<button type="button" class="sx-btn ${has?'':'red'}" data-paper="${key}" ${u.busy?'disabled':''}>${u.busy?'Uploading…':has?'Replace or add a page':'Upload '+label}</button>${u.error?`<span class="sx-err" role="alert">${esc(u.error)}</span>`:''}</div>`;}
function savings(v){
 const by=Object.fromEntries(part(v,6).map(i=>[i.k,i]));
 const check=i=>`<label class="sx-item" data-item="${i.k}"><input type="checkbox" data-check-off="${i.k}" ${i.done?'checked':''}><span class="q">${i.label}<small>${i.hint}</small></span><span>${esc(amount[i.k]()||'')}</span></label>`;
 const source=!by.escrow.done?'':`<div class="sx-sub">Where is the deposit coming from?<br><button type="button" class="sx-btn ${v.src==='mine'?'sel':''}" data-source="mine">My money</button><button type="button" class="sx-btn ${v.src==='gift'?'sel':''}" data-source="gift">A gift</button>${v.src==='mine'?(v.bankDone?'<div><b>✓ Your bank statements from Step 5 show it.</b></div>':`<div>Upload a recent bank statement showing the money. Include every page.</div>${paper('deposit:0','my bank statement',v.deposit)}`):''}${v.src==='gift'?`<ol><li>A signed gift letter: the giver’s name, how they’re related to you, the amount, and that you don’t have to pay it back.${paper('gift:0','gift letter',v.gifts(1))}</li><li>The giver’s bank statement showing they have the money.${paper('gift:1','giver’s statement',v.gifts(2))}</li><li>Proof the money was sent to you.${paper('gift:2','proof of transfer',v.gifts(3))}</li></ol><small>Talk to us before any money moves. Your loan program sets the final gift rules.</small>`:''}</div>`;
 return `<h2 style="font-size:24px">${tally(v,6)} checked off</h2><p class="sx-disc up"><b>Good to know:</b> This is the bare minimum to have saved. More may be required of you.</p>${check(by.escrow)}${source}<div class="sx-item" data-item="proof">${tick(by.proof)}<span class="q">Deposit proof<small>${by.proof.done?'We have it.':'Checks itself off when your deposit papers are in.'}</small></span></div>${['appraisal','inspection','cushion'].map(k=>check(by[k])).join('')}<div class="sx-back">You may get some of this money credited back at closing. It’s possible, not guaranteed, so plan as if you won’t.</div>`;
}
const heads={};
function head(i){
 const panel=q(`[data-panel="${VIEWS[i]}"]`);if(!panel)return null;
 if(!heads[i]){const h=document.createElement('div');h.className='sx';h.dataset.head=i;panel.prepend(h);heads[i]=h;
  if(i===0){const rent=panel.querySelector('.cp-head');if(rent){const fold=document.createElement('details');fold.className='sx-fold';fold.innerHTML='<summary>What is renting costing you?</summary>';rent.before(fold);const line=fold.previousElementSibling;if(line?.classList.contains('eyebrow'))fold.append(line);fold.append(rent);}}}
 return heads[i];
}
function drawStep(v,i){
 const h=head(i);if(!h)return;const done=complete(v,i),s=STEPS[i];
 h.innerHTML=`<div class="sx-hdr"><div class="lab">${i<4?'Worth 25% of your 100%':'Finish your file'}${done?' · ✓ Done':''}</div><div class="S" role="heading" aria-level="1">Step ${i+1}</div><div class="N">${s[0]}</div><button type="button" class="sx-btn" data-tour="${i}">▶ Show me how to do Step ${i+1}</button><div class="sx-two"><div><b>WHAT TO DO</b>${s[2]}</div><div><b>YOU’RE DONE WHEN</b>${s[3]}</div></div><button type="button" class="sx-btn" data-step-go="home">See all six steps</button>${i<5?`<button type="button" class="sx-btn ${done?'red':''}" data-step-go="${i+1}">Next: Step ${i+2}</button>`:''}</div>${i===4?documents(v):i===5?savings(v):''}`;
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
 else if(d.source)save(c=>{c.escrow={...c.escrow,src:d.source};});
 else if(d.paper)send(d.paper);
 else if(d.add==='report'){show(0);const r=q('[data-workbook="reports"]');if(r?.getAttribute('aria-expanded')==='false')r.click();r?.scrollIntoView({block:'center'});}
 else if(d.add){const card=q(`[data-dw-category="${d.add}"]`);if(card){if(card.tagName==='DETAILS')card.open=true;card.scrollIntoView({block:'start'});card.querySelector('input[type=file]')?.focus({preventScroll:true});}}
});
root.addEventListener('change',event=>{const k=event.target.dataset?.checkOff;if(!k||demo)return;const on=event.target.checked;save(c=>{if(on)c[k]={...c[k],at:new Date().toISOString()};else delete c[k];});});
for(const name of ['prephub-scores','prephub-documents-updated','prephub-workbook-loaded','prephub-credit-workbook-saved'])window.addEventListener(name,()=>{if(!demo)draw();if(name!=='prephub-scores')later();});
window.PrepHubSteps={VIEWS,show,draw,real,setDemo(v){demo=v;draw();},demo:()=>demo};
draw();
})();
