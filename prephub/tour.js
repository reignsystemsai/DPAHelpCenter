// Short guided tours: one for My PREPHUB and one for each step. They play once by themselves, then only when tapped.
// While a tour runs the page shows sample progress. Nothing the client saved is touched.
(()=>{
const root=document.getElementById('homebuyer-credit-staging'),X=window.PrepHubSteps,wait=ms=>new Promise(r=>setTimeout(r,ms)),q=s=>root.querySelector(s);
const DOCS=['id','rep','pay','w2','t1','t2','bank'],FEES=['escrow','proof','appraisal','inspection','cushion'];
let state;
const demo=()=>{const base=window.PrepHubFileModel.file({}).items.map(i=>({...i,done:state.on.has(i.k)}));X.setDemo({scores:Object.fromEntries(X.VIEWS.slice(0,4).map((v,i)=>[v,state.level>i?25:0])),items:base,src:state.src||'',gifts:()=>false,deposit:state.on.has('proof'),bankDone:false});};
const page=(view,level,on=[],src='')=>{state={level,on:new Set(on),src};demo();window.PrepHubView.show(view);};
const panel=()=>[...root.querySelectorAll('[data-panel]')].find(p=>!p.hidden),head=()=>panel().querySelector('.sx-hdr'),goal=()=>q('.sx-goal'),segment=i=>()=>root.querySelectorAll('.sx-trk i')[i],item=k=>()=>panel().querySelector(`[data-item="${k}"]`);
const text=(re,tags='button,label,h2,h3,summary,strong,span,p')=>()=>[...panel().querySelectorAll(tags)].filter(e=>!e.closest('.sx')&&e.offsetWidth>10&&e.offsetHeight>8&&re.test((e.innerText||'').trim())).sort((a,b)=>a.innerText.length-b.innerText.length)[0];
const field=s=>()=>{const e=q(s);return e?.closest('label')||e;};
const stop=(i,t,d,el,o={})=>({t,d,s:7,go:()=>page(X.VIEWS[i],Math.min(i,4),o.on,o.src),el,...o});
const finish=i=>({t:i===3?'That’s 100%. You’re DPA Ready.':`Step ${i+1} is done. That’s ${i?'another ':''}25%.`,d:i===3?'Four steps done. The DPA Help Center sees it too. Two more steps finish your file.':'Your score goes up, and the DPA Help Center sees that you finished it.',go:()=>page('overview',i),el:goal,dot:segment(i),next:`Do Step ${i+1} now`,to:i,
 run:async ok=>{await wait(1300);if(!ok())return;state.level=i+1;demo();point(segment(i));tap();await wait(500);if(ok())note(i===3?'100% DPA Ready.':`Step ${i+1} complete. You’re at ${(i+1)*25}%.`);}});
const checkOff=(keys,first=1300)=>async ok=>{for(const k of keys){await wait(first);if(!ok())return;point(item(k));tap();await wait(300);if(!ok())return;state.on.add(k);demo();}};
const list=()=>panel().querySelector('.sx h2');
const TOURS={
home:[
 {t:'Welcome to PREPHUB.',d:'This is your place to work and get prepared to buy a home.',s:6,go:()=>page('overview',0),el:()=>panel().querySelector('h1')},
 {t:'Your score starts here.',d:'Each of the first four steps adds 25%. Watch it go up as you finish them.',s:9,go:()=>page('overview',0),el:goal,dot:segment(0),run:async ok=>{for(let i=1;i<5;i++){await wait(1100);if(!ok())return;state.level=i;demo();point(segment(i-1));tap();}}},
 {t:'Six steps. Go in order.',d:'Every step has its own short tour that shows you what to do.',s:7,go:()=>page('overview',0),el:()=>q('#steps-list .sx-part')},
 {t:'We see your progress too.',d:'When you finish something, the DPA Help Center gets it. No emails back and forth.',s:8,go:()=>page('overview',1),el:goal,dot:segment(0),run:async ok=>{await wait(900);if(ok())note('Step 1 complete. You’re at 25%.');}},
 {t:'Join us live every month.',d:'Last Tuesday, 7:00 PM ET. Save your seat, add it to your calendar, and bring your questions.',s:8,go:()=>page('overview',0),el:()=>q('.live-bar'),dot:()=>q('[data-live="calendar"]')},
 {t:'Stuck? Ask us.',d:'You don’t have to figure this out alone. Tap here any time.',s:6,go:()=>page('overview',0),el:()=>q('[data-support]')},
 {t:'You’re ready to start.',d:'Take it one step at a time. Step 1 is your credit.',go:()=>page('overview',0),el:goal,dot:()=>q('.sx-goal .sx-btn'),next:'Start Step 1',to:0}],
0:[stop(0,'Step 1 is your credit.','The goal is a score of 640 or higher.',head),stop(0,'Enter your middle score.','Lenders pull three scores and use the one in the middle.',field('#credit-readiness-fico')),stop(0,'Check the box.','This tells us the score you entered is right.',field('#credit-readiness-confirm')),stop(0,'Under 640? Start here.','Upload your credit reports and PREPHUB shows you what to work on.',()=>q('[data-workbook="reports"]')),finish(0)],
1:[stop(1,'Step 2 is your income and bills.','This shows you what monthly payment fits you.',head),stop(1,'Tell us what you earn.','Type it in, or upload a pay stub to help fill it in for you.',text(/^Upload My Pay Stub$/)),stop(1,'Add your monthly bills.','Car, credit cards, student loans. Use the monthly payment, not what you owe.',text(/^What payments does your household make/)),stop(1,'Plan your house payment.','Try a number and see if it fits your income.',text(/^Proposed total monthly housing payment/)),stop(1,'Save your numbers.','Tap this so your work is kept.',text(/^Save My Numbers$/)),finish(1)],
2:[stop(2,'Step 3 is your work history.','We need your last two years.',head),stop(2,'Watch your two years fill in.','This bar grows as you add each job.',()=>q('#eh-meter')?.closest('.eh-box')),stop(2,'Add your job.','Your employer, your job title, and the day you started.',text(/^Employer name/)),stop(2,'Changed jobs? Add those too.','You don’t need two years at one job.',text(/Add Previous Employer/)),stop(2,'Save your history.','Tap this so your work is kept.',text(/^Save My History$/)),finish(2)],
3:[stop(3,'Step 4 is your taxes.','Tell us which years you filed.',head),stop(3,'Start with your newest return.','Mark it filed. You can upload it here too.',text(/^\d{4} Federal Tax Return/i,'summary,h2,h3,strong,span')),stop(3,'We need two years.','Do the same for the year before it.',text(/^Your filing plan$/)),stop(3,'Haven’t filed? Tap this.','We’ll connect you with a tax professional.',text(/^Help me file my taxes$/,'button')),finish(3)],
4:[stop(4,'Step 5 is your documents.','Everything your lender starts with, in one place.',head),stop(4,'Upload it, and it checks off.','Send a file or a clear phone photo. Your count goes up each time.',list,{s:9,tall:330,dot:item('id'),run:checkOff(['id','rep','pay'])}),stop(4,'We get it right away.','Your loan officer sees each document as you add it. No emails back and forth.',list,{s:8,tall:330,on:['id','rep','pay'],run:async ok=>{await wait(900);if(ok())note('Your pay stubs were received.');}}),
 {t:'All in? Step 5 is done.',d:'One step left: the money you have saved.',go:()=>page('overview',4,DOCS),el:goal,dot:segment(4),run:async ok=>{await wait(900);if(ok())note('All your documents are in.');},next:'Do Step 5 now',to:4}],
5:[stop(5,'Step 6 is your savings.','This is the money that lets us take a home off the market.',head),stop(5,'Have your deposit? Check it.','Then tell us if it’s your money or a gift.',list,{s:9,tall:330,dot:item('escrow'),run:async ok=>{await checkOff(['escrow'],1400)(ok);await wait(900);if(ok())point(()=>panel().querySelector('[data-source="gift"]'));}}),stop(5,'A gift is okay.','We show you the three papers we need from the person giving it.',()=>panel().querySelector('.sx-sub'),{s:8,on:['escrow'],src:'gift'}),stop(5,'Check off the rest.','Appraisal, inspection, and a little extra for surprises.',item('appraisal'),{s:8,dot:item('appraisal'),run:checkOff(['appraisal','inspection','cushion'],1200)}),stop(5,'Some may come back to you.','It’s possible at closing, not guaranteed. Plan as if it won’t.',()=>panel().querySelector('.sx-back')),
 {t:'Your file is complete.',d:'Doug gets the alert and reviews your file. That’s when we go to work for you.',go:()=>page('overview',4,[...DOCS,...FEES],'mine'),el:goal,dot:segment(5),run:async ok=>{await wait(900);if(ok())note('Your file is ready for Doug to review.');},next:'Do Step 6 now',to:5}]};
let wrap,hole,dot,card,bubble,steps,key,i=0,turn=0,stopped=false,held=false,frame,came;
const tap=()=>{dot.classList.remove('tap');void dot.offsetWidth;dot.classList.add('tap');},note=t=>{bubble.innerHTML='<small>DPA HELP CENTER</small>';bubble.append('✓ '+t);bubble.classList.add('on');};
const point=find=>{const e=find?.();if(!e)return;const r=e.getBoundingClientRect();dot.style.left=(r.width>120?r.right-18:r.left+r.width/2)+'px';dot.style.top=(r.top+Math.min(r.height/2,28))+'px';};
function place(s){
 const e=s.el()||head()||goal(),high=innerHeight,phone=innerWidth<=640,room=phone?high-card.offsetHeight-28:high;let r=e.getBoundingClientRect();const h=s.tall||r.height;
 scrollBy({top:r.top-(h>room*.6?16:Math.max(phone?24:70,(room-h)/4)),behavior:'instant'});r=e.getBoundingClientRect();
 const y=Math.max(6,r.top-10),x=Math.max(4,r.left-10),height=Math.min(h+20,room-y-10),width=Math.min(r.width+20,innerWidth-x-4);
 hole.style.cssText=`left:${x}px;top:${y}px;width:${width}px;height:${Math.max(40,height)}px`;
 let left=r.left,at=y+height+16;if(r.width<260&&r.right<innerWidth*.4){left=r.right+34;at=Math.max(14,Math.min(y,high-card.offsetHeight-14));}else if(at+card.offsetHeight>high-10){at=y-card.offsetHeight-16;if(at<10)at=high-card.offsetHeight-14;}
 card.style.left=Math.max(14,Math.min(left,innerWidth-card.offsetWidth-24))+'px';card.style.top=at+'px';point(s.dot?.()?s.dot:()=>e);
}
function show(){
 const mine=++turn,s=steps[i],last=i===steps.length-1,ok=()=>mine===turn&&!!wrap;cancelAnimationFrame(frame);bubble.classList.remove('on');s.go();
 card.innerHTML=`<button type="button" class="tour-x" aria-label="Close tour">×</button><div class="l">${key==='home'?'Tour':'Step '+(Number(key)+1)+' tour'} · ${i+1} of ${steps.length}${last?'':' · hold to pause'}</div><h3>${s.t}</h3><p>${s.d}</p><div class="tour-bar"${last?' style="visibility:hidden"':''}><i></i></div><div class="tour-btns"><button type="button" class="tour-skip">${last?'↺ Replay':'Close tour'}</button>${i?'<button type="button" class="tour-back">Back</button>':''}${last?'':`<button type="button" class="tour-stop">${stopped?'Play':'Stop'}</button>`}<button type="button" class="tour-next">${last?s.next:'Next'}</button></div>`;
 const on=(name,action)=>{const b=card.querySelector('.tour-'+name);if(b)b.onclick=action;};
 on('x',()=>end());on('skip',()=>{if(last){i=0;stopped=false;show();}else end();});on('back',()=>{i--;show();});on('next',()=>{if(last)end(s.to);else{i++;show();}});on('stop',e=>{stopped=!stopped;e.target.textContent=stopped?'Play':'Stop';});
 place(s);card.focus({preventScroll:true});s.run?.(ok);
 if(last)return;let used=0,at=performance.now();const bar=card.querySelector('.tour-bar i');
 frame=requestAnimationFrame(function step(now){if(!ok())return;if(!stopped&&!held)used+=Math.min(now-at,100);at=now;bar.style.width=Math.min(100,used/s.s/10)+'%';if(used>=s.s*1000){i++;show();}else frame=requestAnimationFrame(step);});
}
const keys=e=>{if(e.key==='Escape')end();if(e.key==='Tab'){const b=[...card.querySelectorAll('button')],n=b.indexOf(document.activeElement);e.preventDefault();b[(n+(e.shiftKey?-1:1)+b.length)%b.length].focus();}},resized=()=>wrap&&place(steps[i]);
function end(to=key){
 if(!wrap)return;turn++;cancelAnimationFrame(frame);wrap.remove();wrap=null;removeEventListener('keydown',keys);removeEventListener('resize',resized);X.setDemo(null);X.show(to==='home'?'home':Number(to));came?.isConnected&&came.focus({preventScroll:true});
}
function start(which){
 if(wrap)return;key=String(which);steps=TOURS[key];seen(key);came=document.activeElement;i=0;held=false;stopped=matchMedia('(prefers-reduced-motion:reduce)').matches;
 wrap=document.createElement('div');wrap.className='tour';wrap.innerHTML='<div class="tour-hole"></div><div class="tour-dot"></div><div class="tour-note" role="status"></div><div class="tour-card" role="dialog" aria-modal="true" aria-label="PREPHUB tour" tabindex="-1"></div>';document.body.append(wrap);[hole,dot,bubble,card]=wrap.children;
 card.addEventListener('pointerdown',e=>{if(!e.target.closest('button'))held=true;});for(const n of ['pointerup','pointercancel','pointerleave'])card.addEventListener(n,()=>{held=false;});addEventListener('keydown',keys);addEventListener('resize',resized);show();
}
const watched=()=>window.PrepHubSectionSave?.readTours?.()||{};
function seen(k){const w=watched();if(!w[k])window.PrepHubSectionSave?.writeTours?.({...w,[k]:new Date().toISOString()});}
// First visit to a page: play its tour, once the account is open and nothing else is in the way.
let checking;
function first(){clearTimeout(checking);checking=setTimeout(()=>{
 if(wrap||!window.PrepHubWorkbookLoaded)return;if(document.body.classList.contains('prep-locked')){first();return;}if(document.querySelector('dialog[open]'))return;
 const view=panel()?.dataset.panel,k=view==='overview'?'home':String(X.VIEWS.indexOf(view));if(TOURS[k]&&!watched()[k])start(k);},500);}
addEventListener('prephub-workbook-loaded',first);first();
const open=window.PrepHubView.show;window.PrepHubView.show=view=>{open(view);if(!wrap)first();};
window.PrepHubTour={start,end:()=>end(),TOURS,go:n=>{i=n;stopped=true;show();}};
})();
