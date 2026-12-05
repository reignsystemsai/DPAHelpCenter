const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

const html=fs.readFileSync(__dirname+'/../index.html','utf8');
const source=html.slice(html.indexOf('window.dpaSubmitQualification=async function(){'),html.indexOf('\nfunction dpaUpdateScore(){'));

function fixture({score=75,areas=['credit'],fail=false,callRequested=false,signedIn=true}={}){
 const elements=new Map(),navigations=[];
 let finish;
 const el=id=>{
  if(!elements.has(id))elements.set(id,{textContent:'',style:{},children:[],append(...items){this.children.push(...items);}});
  return elements.get(id);
 };
 el('voiceOptIn').checked=callRequested;
 const email='buyer@example.com';
 const window={location:{href:'https://www.dpahelpcenter.com/',assign:url=>navigations.push(url)}};
 const localStorage={getItem:key=>key==='dpa-prephub-auth-v2'&&signedIn
  ?JSON.stringify({user:{email},expires_at:Date.now()/1000+300}):null};
 const context={window,localStorage,document:{getElementById:el},URL,qualificationSubmitted:false,
  leadData:{readiness_score:score,email},calculateScore(){},buildResultsUrl:()=>score===100?'/application/':'/prephub/?lead=original&score='+score,
  buildDeficiencyList:()=>areas.map(key=>({key})),updateHiddenPayload(){},dpaGoToStep(){},
  sendPrepHubIntake:()=>new Promise((resolve,reject)=>{finish=()=>fail?reject(Error('Save unavailable')):resolve({lead_id:'saved-lead'});})};
 vm.runInNewContext(source,context);
 return {window,el,navigations,resolve:()=>finish()};
}

test('verified browser sessions open the saved lead at the correct PREPHUB section',async()=>{
 for(const [area,view] of [['credit','credit'],['dti','income'],['job','employment'],['taxes','taxes']]){
  const f=fixture({areas:[area]});
  const saving=f.window.dpaSubmitQualification();
  assert.equal(f.navigations.length,0);
  f.resolve();
  await saving;
  const url=new URL(f.navigations[0]);
  assert.equal(url.pathname,'/prephub/');
  assert.equal(url.searchParams.get('lead'),'saved-lead');
  assert.equal(url.searchParams.get('view'),view);
 }
});

test('new buyers see the one-tap email instruction without being redirected to a requesting screen',async()=>{
 const f=fixture({signedIn:false});
 const saving=f.window.dpaSubmitQualification();
 f.resolve();
 await saving;
 assert.equal(f.navigations.length,0);
 assert.equal(f.el('finalScoreStatus').textContent,'Check your email');
 assert.match(f.el('resultsIntro').textContent,/Tap it once/);
});

test('failed intake stays on the retry screen',async()=>{
 const f=fixture({fail:true});
 const saving=f.window.dpaSubmitQualification();
 f.resolve();
 await saving;
 assert.equal(f.navigations.length,0);
 assert.match(f.el('finalTitle').textContent,/couldn’t save/);
});

test('100 percent intake retains application choices',async()=>{
 const f=fixture({score:100,areas:[],callRequested:true});
 const saving=f.window.dpaSubmitQualification();
 f.resolve();
 await saving;
 assert.equal(f.navigations.length,0);
 assert.equal(f.el('beginAppBtn').style.display,'block');
 assert.match(f.el('resultsIntro').textContent,/workshop and your personal application link/);
});

test('repeat buyers proceed into the capture flow with their answer retained',()=>{
 const nodes=new Map();
 const element=id=>{
  if(!nodes.has(id))nodes.set(id,{style:{},classList:{add(v){this.shown=v;},remove(){}},focus(){}});
  return nodes.get(id);
 };
 const window={},leadData={state:'GA'};
 const code=html.slice(html.indexOf('function dpaSetFirstHome('),html.indexOf('window.dpaValidateLocation='));
 vm.runInNewContext(code,{window,leadData,document:{getElementById:element,querySelector:element},buyerStates:{GA:'Georgia'},updateHiddenPayload(){}});
 window.dpaNoPath();
 assert.equal(leadData.first_home,'no');
 assert.equal(element('locationBox').classList.shown,'show');
 assert.match(html,/first_home:leadData[.]first_home/);
});

test('repeat buyer contact is saved once, with a retry on failure and a neutral confirmation',async()=>{
 const nodes=new Map();
 const el=id=>{
  if(!nodes.has(id))nodes.set(id,{disabled:false,hidden:true,focus(){this.focused=true;}});
  return nodes.get(id);
 };
 const requests=[];
 let finish;
 const window={};
 const context={window,leadData:{first_home:'no'},repeatBuyerSaving:false,repeatBuyerSaved:false,
  document:{getElementById:el},dpaValidateLead(){el('leadNextBtn').disabled=context.repeatBuyerSaving;},
  dpaGoToStep(){assert.fail('Repeat buyers must not enter first-time qualification');},
  sendPrepHubIntake:type=>{requests.push(type);return new Promise((resolve,reject)=>{finish={resolve,reject};});}};
 const code=html.slice(html.indexOf('async function dpaSubmitRepeatBuyer()'),html.indexOf('function dpaRenderQuestion()'));
 vm.runInNewContext(code,context);

 const first=window.dpaSaveLeadAndContinue();
 window.dpaSaveLeadAndContinue();
 assert.deepEqual(requests,['repeat_buyer_capture']);
 assert.equal(el('repeatBuyerConfirmation').hidden,true);
 finish.reject(Error('Unavailable'));
 await first;
 assert.equal(el('repeatBuyerError').hidden,false);
 assert.equal(el('leadNextBtn').disabled,false);

 const retry=window.dpaSaveLeadAndContinue();
 finish.resolve();
 await retry;
 assert.equal(el('buyerContactForm').hidden,true);
 assert.equal(el('repeatBuyerConfirmation').hidden,false);
 assert.equal(el('repeatBuyerTitle').focused,true);
});
