const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{stripTypeScriptTypes}=require('node:module');
const html=fs.readFileSync('index.html','utf8');
function browser(fetcher,storage={setItem(){}}){const timers=[],leadData={email:'sample@example.invalid',lead_id:'DPA-sample'},elements=new Map();const context={AbortController,PREPHUB_INTAKE_URL:'https://example.invalid/intake',SUPABASE_PUBLISHABLE_KEY:'public-test',leadData,makePayload:()=>({lead_id:leadData.lead_id}),document:{getElementById:id=>{if(!elements.has(id))elements.set(id,{});return elements.get(id);}},localStorage:storage,fetch:fetcher,setTimeout:fn=>{timers.push(fn);return fn;},clearTimeout:()=>{}};vm.runInNewContext(html.slice(html.indexOf('async function sendPrepHubIntake('),html.indexOf('programEl.innerHTML=')),context);return {send:(type='qualification_final')=>context.sendPrepHubIntake(type),timers};}
test('a stalled save reaches a bounded retry error instead of loading forever',async()=>{const f=browser((u,o)=>new Promise((resolve,reject)=>o.signal.addEventListener('abort',()=>reject(Object.assign(Error('Aborted'),{name:'AbortError'})))));const pending=f.send();f.timers[0]();await assert.rejects(pending,/TRY AGAIN/);});
test('blocked Safari storage cannot turn a successful server save into a failure',async()=>{const f=browser(async()=>({ok:true,json:async()=>({ok:true,lead_id:'DPA-sample'})}),{setItem(){throw Error('Storage blocked');}});assert.equal((await f.send()).ok,true);});
test('final CTA has one results action and obtains call permission from the initial checkbox',()=>{assert.match(html,/>GET MY RESULTS<\/button>/);assert.doesNotMatch(html,/GET MY RESULTS \+ DAISY CALL|id="resultsOnlyBtn"|id="voiceCallDisclosure"/);assert.match(html,/leadData.voice_call_requested=document.getElementById\("voiceOptIn"\)\?\.checked===true/);});
test('saving returns with a durable call request while external sync and email remain blocked',async()=>{let handler,saved=false,called=false,background=[];const never=new Promise(()=>{});const db={from:table=>{const q={upsert(){if(table==='prephub_leads')saved=true;return q;},delete(){return q;},eq(){return q;},select(){return q;},single:async()=>({data:{id:'internal-sample'},error:null}),insert(){return q;},then(resolve){resolve({data:[],error:null});}};return q;},auth:{admin:{generateLink:()=>never}}};const source=stripTypeScriptTypes(fs.readFileSync('supabase/functions/prephub-intake/index.ts','utf8'),{mode:'transform'}).replace(/^import[^\n]*\n/gm,'');vm.runInNewContext(source,{createClient:()=>db,normalizeSmsConsent:()=>({opted_in:false}),intakeConsent:input=>input,enqueueIntakeCall:async()=>{assert.equal(saved,true);return {job_id:'sample-job',status:'pending'};},runIntakeCalls:async()=>{called=true;},EdgeRuntime:{waitUntil:p=>background.push(p)},Deno:{env:{get:k=>k==='HELUX_API_KEY'?'test':undefined},serve:f=>handler=f},Request,Response,URL,AbortSignal,console,fetch:()=>never});const response=await handler(new Request('https://example.invalid',{method:'POST',body:JSON.stringify({lead_id:'DPA-sample',email:'sample@example.invalid',first_name:'Sample',last_name:'Buyer',phone:'2025550101',readiness_score:100,credit_640_plus:'Yes',income_70k_plus:'Yes',job_history_2yrs:'Yes',tax_returns_2yrs:'Yes'})}));assert.equal(response.status,200);const result=await response.json();assert.equal(result.email_status,'queued');assert.equal(result.auto_call.job_id,'sample-job');assert.equal(called,true);assert.equal(background.length,2);});

test('repeat contact uses a distinct request and requires a saved repeat-buyer receipt',async()=>{
 const f=browser(async(_url,request)=>{
  assert.equal(request.method,'PUT');
  assert.equal(JSON.parse(request.body).lead_id,'DPA-REPEAT-sample');
  return {ok:true,json:async()=>({ok:true,lead_id:'DPA-REPEAT-sample'})};
 },{setItem(){assert.fail('Repeat buyer should not create PREPHUB sign-in state');}});
 await assert.rejects(f.send('repeat_buyer_capture'),/couldn’t confirm/);
});

test('repeat contact saves consent and location without opening the first-time journey',async()=>{
 let handler, saved;
 const db={from(table){
  assert.equal(table,'prephub_leads');
  return {
   upsert(row){saved=row;return this;},
   select(){return this;},
   async single(){return {data:{lead_id:saved.lead_id,route:saved.route,first_time_buyer:saved.assessment.first_time_buyer}};}
  };
 }};
 const source=stripTypeScriptTypes(fs.readFileSync('supabase/functions/prephub-intake/index.ts','utf8'),{mode:'transform'}).replace(/^import[^\n]*\n/gm,'');
 vm.runInNewContext(source,{createClient:()=>db,normalizeSmsConsent:value=>value,intakeConsent:value=>value,
  EdgeRuntime:{waitUntil(){assert.fail('Repeat intake must not start background outreach');}},
  Deno:{env:{get(){}},serve(fn){handler=fn;}},Request,Response,URL,console});
 const input={lead_id:'DPA-REPEAT-sample',email:'sample@example.invalid',first_name:'Sample',last_name:'Buyer',
  phone:'2025550101',state:'FL',city:'Orlando',zip:'32801',first_home:'no',readiness_score:100,
  marketing_email_consent:{opted_in:true},voice_consent:{requested:false},sms_consent:{opted_in:false}};
 const request=(method,body=input)=>new Request('https://example.invalid',{method,body:JSON.stringify(body)});
 assert.equal((await handler(request('POST'))).status,400);
 assert.equal((await handler(request('PUT',{...input,zip:''}))).status,400);
 assert.equal(saved,undefined);
 const response=await handler(request('PUT'));
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,lead_id:input.lead_id,route:'repeat_buyer_review',first_time_buyer:'no'});
 assert.equal(saved.city,'Orlando');
 assert.equal(saved.zip,'32801');
 assert.equal(saved.assessment.state,'FL');
 assert.equal(saved.assessment.first_home,'no');
 assert.equal(saved.assessment.marketing_email_consent.opted_in,true);
 assert.equal(saved.assessment.voice_consent.requested,false);
 assert.equal(saved.assessment.sms_consent.opted_in,false);
 assert.equal(saved.initial_readiness_score,undefined);
});
