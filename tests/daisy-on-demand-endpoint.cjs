const {asksWhoIsOnline,onlinePresenceReport}=require('../supabase/functions/manager-daisy/online-presence.mjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{stripTypeScriptTypes}=require('node:module');
const code=stripTypeScriptTypes(fs.readFileSync('supabase/functions/manager-daisy/index.ts','utf8').replace(/^import .*\n/gm,''));
function fixture({direct=false,saved=false,question=null,intentResolver=null,scriptNumber=null,toolCall=null,role='owner',presence=null}={}){let handler,modelRequests=[],draftWrites=0;const reads=[];class Q{constructor(t){this.t=t;reads.push(t);}select(){return this;}eq(){return this;}gte(){return this;}order(){return this;}limit(){return this;}not(){return this;}or(){return this;}then(a,b){return Promise.resolve({data:[],error:null}).then(a,b);}}
 const context={Deno:{serve:f=>handler=f,env:{get:k=>k==='OPENAI_API_KEY'?'test-key':undefined}},Request,Response,URL,console,crypto,Map,Set,Date,AbortSignal,db:()=>({from:t=>new Q(t),rpc:async name=>{reads.push(name);return {data:presence};}}),manager:async()=>({role,user_id:'owner'}),asksWhoIsOnline,onlinePresenceReport,commandHistory:h=>h||[],recentOwnerCallContext:()=>null,ownerCallInstruction:q=>/^(?:call|dial|ring)\b/i.test(q),savedScriptNumber:scriptNumber||(()=>null),prepareDirectNumberCall:async()=>{draftWrites++;throw Error('Unexpected draft write');},dispatchSavedScriptCommand:async(c,m,q,h)=>((intentResolver&&intentResolver(q,h))||saved)?{answer:'Calling using script 40.',action:{id:'saved-test',status:'submitted',provider_id:'mock-provider'}}:null,dispatchOwnerCallRequest:async(c,m,b)=>{if((intentResolver&&intentResolver(b.question,b.history))||saved)return {answer:'Calling using script 40.',action:{id:'saved-test',status:'submitted',provider_id:'mock-provider'}};if(direct)return {answer:'Calling now.',action:{id:'direct-test',status:'submitted',payload:{call_mode:'direct_number'}}};return null;},cancelOwnerCallRequest:async()=>{},beginCommandAudit:async()=>async()=>true,reviewableActions:()=>[],businessClean:v=>v,onDemandCatalog:{clients:{loaded:false}},stopCallCommand:()=>false,resolveDirectCallCommand:q=>q,directCallTarget:()=>direct?'+13055550101':null,dispatchDirectCommand:async()=>({ok:true,answer:'Calling now.',action:{id:'direct-test',status:'submitted'}}),analystInstructions:'Answer the current question.',fetch:async(url,options)=>{modelRequests.push(JSON.parse(options.body));if(toolCall&&modelRequests.length===1)return Response.json({output:[{type:'function_call',call_id:'mock-tool',name:toolCall,arguments:JSON.stringify({phone:'+13055550101'})}]});return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Hi Rain, how can I help you?'}]}]});}};
 for(const name of ['stopCallTool','crmQueryTool','directNumberTool','prepareActionTool','savedScriptTool','finalizeScriptTool','manageScriptTool','editScriptTool','callerSettingsTool','workflowTool','overrideCallTool','cancelActionTool','capabilitiesTool','executeActionTool'])context[name]={type:'function',name};context.iso=t=>new Date(t).toISOString();vm.runInNewContext(code,context);
 return {reads,modelRequests,get draftWrites(){return draftWrites;},request:async()=>{const r=await handler(new Request('https://example.com',{method:'POST',body:JSON.stringify({action:'report',question:question||(direct?'Call 3055550101 and tell them hello.':'Daisy, are you there?'),request_id:'11111111-1111-4111-8111-111111111111',selected_script_id:''})}));return {status:r.status,body:await r.json()};}};
}
test('A greeting reaches OpenAI without a forced CRM query or a CRM snapshot',async()=>{const f=fixture(),r=await f.request();assert.equal(r.status,200);assert.equal(r.body.answer,'Hi Rain, how can I help you?');assert.deepEqual(f.reads,[]);assert.equal(f.modelRequests.length,1);assert.equal(f.modelRequests[0].tool_choice,'auto');const facts=JSON.parse(f.modelRequests[0].input[0].content).fresh_crm_facts;assert.equal(facts.clients,undefined);assert.equal(facts.manager_context,undefined);assert.equal(r.body.client_context_count,0);});

test('A complete direct command bypasses report context and the analytical tool loop',async()=>{const f=fixture({direct:true}),r=await f.request();assert.equal(r.status,200);assert.equal(r.body.mode,'direct_call');assert.equal(r.body.answer,'Calling now.');assert.deepEqual(f.reads,[]);assert.equal(f.modelRequests.length,0);});

test('saved-script call command dispatches without the analytical model or a repeated review',async()=>{const f=fixture({saved:true}),r=await f.request();assert.equal(r.status,200);assert.equal(r.body.mode,'saved_script_call');assert.equal(r.body.action_drafts[0].provider_id,'mock-provider');assert.equal(f.modelRequests.length,0);assert.deepEqual(f.reads,[]);});


test('the actual latest dictated wording reaches the saved-script endpoint path without an analytical turn',async()=>{const {savedScriptIntent}=await import('../supabase/functions/_shared/saved-script-dispatch.ts');const f=fixture({question:'Jake Paul Daisy call +13055550101 you script number 40',intentResolver:savedScriptIntent});const r=await f.request();assert.equal(r.body.mode,'saved_script_call');assert.equal(f.modelRequests.length,0);assert.equal(f.draftWrites,0);});

test('even an analytical fallback cannot create a custom-number replacement for a selected script',async()=>{const {savedScriptNumber}=await import('../supabase/functions/_shared/saved-script-dispatch.ts');const f=fixture({question:'I am still trying to call +13055550101 with script number 40',scriptNumber:savedScriptNumber,toolCall:'prepare_direct_number_call'});const r=await f.request();assert.equal(r.status,200);assert.equal(f.draftWrites,0);assert.match(f.modelRequests[1].input.at(-1).output,/existing script number/);});

test('latest omitted-call dictation bypasses the model and custom-call tool at the actual endpoint',async()=>{
 const {savedScriptIntent}=await import('../supabase/functions/_shared/saved-script-dispatch.ts');
 const f=fixture({question:"Daisy plus 1 3 0 5 5 5 5 0 1 0 1 the customer's name is Doug go over script number 40 and treat him as a new client",intentResolver:savedScriptIntent});
 const r=await f.request();assert.equal(r.body.mode,'saved_script_call');assert.equal(f.modelRequests.length,0);assert.equal(f.draftWrites,0);
});

test('an unhandled recipient clarification cannot silently become a prepared-only call draft',async()=>{const f=fixture({question:'as lead',toolCall:'prepare_saved_script_call'});const r=await f.request();assert.equal(r.status,200);assert.equal(f.draftWrites,0);assert.match(f.modelRequests[1].input.at(-1).output,/does not request a review draft/);assert.deepEqual(r.body.action_drafts,[]);assert.match(r.body.answer,/No new call was placed/);assert.doesNotMatch(r.body.answer,/existing pending/);});

test('the Ask Daisy endpoint reports live presence without an OpenAI or outreach action',async()=>{
 const f=fixture({question:"Who’s online?",presence:[{website_count:1,as_of:'2026-12-14T15:12:00Z',prephub_clients:[{name:'Test Buyer',tab:'taxes'}]}]});
 const r=await f.request();
 assert.equal(r.status,200);
 assert.match(r.body.answer,/Test Buyer \(Taxes\).*1 anonymous visitor/);
 assert.deepEqual(f.reads,['daisy_owner_online_presence']);
 assert.equal(f.modelRequests.length,0);
 assert.equal(f.draftWrites,0);
 const denied=fixture({question:"Who is online?",role:'partner'});
 assert.equal((await denied.request()).status,403);
 assert.deepEqual(denied.reads,[]);
});
