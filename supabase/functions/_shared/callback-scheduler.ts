import {relativeDelay,callbackZone} from './callback-relative.ts';
import {dailyWorkState,workflowEvent} from './preparation-workflow.ts';
import {prepareScriptSequence,preparationContext} from './call-scripts.ts';
import {executeAction,validatedContent,priorConversations} from './crm-actions.ts';
const check=(r:any)=>{if(r.error)throw Error(r.error.message||'Callback storage unavailable');return r.data;};
export function callbackSlot(value:string,zone:string,now=Date.now(),relative=false){
 if(!/(Z|[+-]\d\d:\d\d)$/.test(value)||!Number.isFinite(Date.parse(value)))throw Error('Exact date, time and timezone required');
 const at=Date.parse(value);if(at<now+(relative?-300000:1000))throw Error('Choose a future callback time');
 try{new Intl.DateTimeFormat('en-US',{timeZone:zone}).format(at);}catch{throw Error('Valid named timezone required');}
 const hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',hourCycle:'h23'}).format(at));const minute=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',minute:'numeric'}).format(at));if(!relative&&(hour<9||hour>18||hour===18&&minute>0))throw Error('Callback calling hours are 9 AM to 6 PM Eastern; choose a time within those hours');
 return {due_at:new Date(Math.max(at,relative?now+1000:at)).toISOString(),timezone:zone};
}

async function scheduleDougCallback(client:any,body:any){
 const turns=Array.isArray(body.transcript)?body.transcript:[];
 const caller=turns.filter((turn:any)=>turn.role==='client');
 const handoffIndex=caller.findIndex((turn:any)=>turn.text===body.doug_handoff_quote);
 if(handoffIndex<0||handoffIndex>=caller.length-1||caller.at(-1)?.text!==body.request_quote||
    body.confirmation_quote!==body.request_quote||!/[0-9]|noon|midnight|o.clock/i.test(body.request_quote))
  throw Error('A human handoff request and a caller-selected time are required.');
 const now=Date.now(),slot=callbackSlot(String(body.callback_at||''),String(body.timezone||''),now,true);
 const at=Date.parse(slot.due_at);
 const eastern=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'numeric',hourCycle:'h23'}).formatToParts(at);
 const hour=Number(eastern.find(p=>p.type==='hour')?.value);
 if(Date.parse(body.callback_at)<=now||eastern.find(p=>p.type==='weekday')?.value==='Sun'||hour<8||hour>=20)
  throw Error('Choose a future time Monday through Saturday, 8 AM to 8 PM Eastern.');
 const source=check(await client.from('daisy_crm_actions').select('id,lead_id,created_by,created_at,executed_at,status').eq('id',body.action_id).eq('kind','call').single());
 if(!source.lead_id||!['executing','submitted','completed','needs_review'].includes(source.status)||
    !(now-Date.parse(source.executed_at||source.created_at)<30*60000))
  throw Error('An active call with a linked lead is required.');
 const step='doug_callback:'+source.id;
 const evidence={source:'client_confirmed_doug_callback',source_action_id:source.id,requested_by:source.created_by,
  handoff_quote:body.doug_handoff_quote,request_quote:body.request_quote,timezone:slot.timezone,scheduled_at:new Date(now).toISOString()};
 const saved=check(await client.from('prephub_followup_jobs').upsert({lead_id:source.lead_id,step_key:step,task_kind:'callback',
  channel:'call',task_owner:'Doug',task_title:'Doug: scheduled callback',due_at:slot.due_at,status:'needs_review',
  reason:'Caller chose a time for Doug to call personally',evidence},{onConflict:'lead_id,step_key',ignoreDuplicates:true}).select('id,due_at'));
 const job=saved[0]||check(await client.from('prephub_followup_jobs').select('id,due_at').eq('lead_id',source.lead_id).eq('step_key',step).single());
 if(Date.parse(job.due_at)!==at)throw Error('A different callback time is already booked for this call.');
 return {ok:true,scheduled:true,callback:job};
}

export async function scheduleClientCallback(client:any,body:any){
 if(body.doug_handoff_quote)return await scheduleDougCallback(client,body);
 const requested=body.requested_time===true;
 const relative=body.relative_seconds?relativeDelay(body.request_quote,{timezone:body.timezone}):null;
 if(body.relative_seconds&&(!relative||Math.abs(relative.seconds-body.relative_seconds)>1||!requested&&callbackZone(body.confirmation_quote)!==body.timezone||Math.abs(Date.parse(body.callback_at)-Date.now()-relative.seconds*1000)>300000))throw Error('Relative callback must match the requested interval');
 const selected=body.client_selected_time===true&&!!confirmedCallback(body,body.transcript);
 const requestedByClient=requested&&body.confirmation_quote===body.request_quote&&Array.isArray(body.transcript)&&body.transcript.some((t:any)=>t.role==='client'&&String(t.text||'')===body.request_quote)&&body.transcript.some((t:any)=>/call.{0,30}back|callback|\bcall me\b/i.test(String(t.text||'')));if(requested&&!requestedByClient)throw Error('Actual customer callback request required');
 const slot=callbackSlot(String(body.callback_at||''),String(body.timezone||''),Date.now(),!!relative||selected||requestedByClient);
 const transcript=Array.isArray(body.transcript)?body.transcript:[],clientWords=transcript.filter((t:any)=>t.role==='client').map((t:any)=>String(t.text||''));
 if(!String(body.request_quote||'').trim()||!clientWords.some((t:string)=>t.includes(body.request_quote))||clientWords.at(-1)!==body.confirmation_quote||!(requestedByClient||relative||callbackConfirmation(body.confirmation_quote)))throw Error('Actual callback request and latest client confirmation required');
 const source=check(await client.from('daisy_crm_actions').select('*').eq('id',body.action_id).eq('kind','call').single());
 if(!['executing','submitted',...(requestedByClient?['completed','needs_review']:[])].includes(source.status)||!Number.isFinite(Date.parse(source.executed_at||source.created_at))||Date.now()-Date.parse(source.executed_at||source.created_at)>30*60000)throw Error('Active approved source call required');
 const settings=check(await client.from('prephub_followup_settings').select('callbacks_enabled').eq('id',true).single());if(!settings.callbacks_enabled)throw Error('Callback scheduling is not enabled');
 const [op,pref]=await Promise.all([client.from('lead_operations').select('archived_at,deleted_at').eq('lead_id',source.lead_id).maybeSingle(),client.from('prephub_contact_preferences').select('call_paused').eq('lead_id',source.lead_id).maybeSingle()]);if(check(op)?.archived_at||op.data?.deleted_at||check(pref)?.call_paused)throw Error('Client calling is paused or inactive');
 const step='client_callback:'+source.id;
 const previous=check(await client.from('prephub_followup_jobs').select('id,due_at,status').eq('lead_id',source.lead_id).eq('step_key',step).maybeSingle());if(previous){if(Date.parse(previous.due_at)!==Date.parse(slot.due_at))throw Error('Callback already saved for a different time; reschedule it in the CRM');return {ok:true,scheduled:true,duplicate:true,callback:previous};}
 const evidence={source:'client_confirmed_callback',source_action_id:source.id,requested_by:source.created_by,request_quote:body.request_quote,confirmation_quote:body.confirmation_quote,timezone:slot.timezone,...(relative?{relative_seconds:relative.seconds}:{}),...((selected||requestedByClient)?{client_selected_time:true}:{}),...(requestedByClient?{requested_time:true}:{}),scheduled_at:new Date().toISOString()};
 const saved=check(await client.from('prephub_followup_jobs').upsert({lead_id:source.lead_id,step_key:step,channel:'call',task_kind:'callback',task_owner:'Daisy',task_title:'Scheduled PrepHub callback',due_at:slot.due_at,status:'pending',reason:'Client-confirmed callback; waiting for due time and daily work authorization',evidence},{onConflict:'lead_id,step_key',ignoreDuplicates:true}).select('id,due_at,status'));
 const job=saved[0]||check(await client.from('prephub_followup_jobs').select('id,due_at,status').eq('lead_id',source.lead_id).eq('step_key',step).single());
 check(await client.from('prephub_followup_jobs').update({status:'canceled',reason:'Superseded by newly confirmed callback',updated_at:new Date().toISOString()}).eq('lead_id',source.lead_id).eq('task_kind','callback').eq('status','pending').neq('id',job.id));
 await workflowEvent(client,source.lead_id,'callback-scheduled:'+source.id,'call_outcome',{status:'pending',stage:'Connected',task_title:'Daisy: scheduled PrepHub callback',due_at:slot.due_at,reason:'Client confirmed callback time',evidence:{...evidence,outcome:'callback',callback_job_id:job.id,summary:'Daisy callback scheduled for '+slot.due_at,client_quote:body.request_quote,identity_confirmed:true}});
 if(typeof EdgeRuntime!=='undefined'&&Date.parse(job.due_at)-Date.now()<120000)EdgeRuntime.waitUntil((async()=>{await new Promise(r=>setTimeout(r,Math.max(1000,Date.parse(job.due_at)-Date.now())));for(let attempt=0;attempt<12;attempt++){const settings=check(await client.from('prephub_followup_settings').select('*').eq('id',true).single());const run=await runDueCallbacks(client,settings,Date.now(),job.id);if(run.processed?.some((p:any)=>p.status==='submitted'||p.status==='needs_review'))break;await new Promise(r=>setTimeout(r,2000));}})());
 return {ok:true,scheduled:true,callback:job};
}
export function confirmedCallback(args:any,transcript:any[]){
 const turns=(transcript||[]).filter((t:any)=>['client','daisy'].includes(t.role)&&String(t.text||'').trim()),last=turns.at(-1);let readback=turns.at(-2);
 if(/^Just to make sure I understand you correctly, was that a yes or a no[?!. ]*$/i.test(String(readback?.text||''))&&turns.at(-3)?.role==='client'&&!/[0-9]|\b(?:instead|actually|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(String(turns.at(-3)?.text||'')))readback=turns.at(-4);
 if(last?.role!=='client'||!callbackConfirmation(last.text)||readback?.role!=='daisy'||/\bor\b/i.test(readback.text))return null;
 const at=Date.parse(args.callback_at);if(!Number.isFinite(at)||callbackZone(readback.text)!==args.timezone)return null;
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:args.timezone,month:'long',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(at).map((p:any)=>[p.type,p.value]));
 const words=String(readback.text).toLowerCase().replace(/[^a-z0-9: ]/g,' ').replace(/\s+/g,' ');
 const date=new RegExp('\\b'+parts.month.toLowerCase()+' '+parts.day+'(?:st|nd|rd|th)?\\b');
 const clock=new RegExp('\\b'+parts.hour+(parts.minute==='00'?'(?::00)?':':'+parts.minute)+'\\s*'+parts.dayPeriod.toLowerCase()+'\\b');
 return date.test(words)&&clock.test(words)?last.text:null;
}
export function callbackConfirmation(value:any){const s=String(value||'').trim().replace(/^(?:uh[ -]*huh|mhm|mm[ -]*hmm)\b/i,'Yes').replace(/^(?:oh|um|uh)[, ]+/i,'');return /^(?:yes|yeah|yep|yup|sure|okay|ok|correct|absolutely|that (?:works|is fine|sounds good)|sounds good|perfect|please do|go ahead)\b/i.test(s)&&!/\b(?:not|don.t|do not|no|wait|but|instead|actually)\b/i.test(s);}
export async function runDueCallbacks(client:any,settings:any,now=Date.now(),callbackId?:string){
 if(!settings.callbacks_enabled||settings.workflow_paused)return {callbacks_enabled:false,processed:[]};

 const stale=await client.from('prephub_followup_jobs').update({status:'needs_review',reason:'Callback dispatch uncertain; reconcile provider before any retry'}).eq('task_kind','callback').eq('status','working').lt('updated_at',new Date(now-10*60000).toISOString());check(stale);
 let query=client.from('prephub_followup_jobs').select('*').eq('task_kind','callback').eq('status','pending').lte('due_at',new Date(now).toISOString());if(callbackId)query=query.eq('id',callbackId);
 const due=check(await query.order('due_at').limit(3)),processed=[];
 for(const job of due){
  if(now-Date.parse(job.due_at)>15*60000){check(await client.from('prephub_followup_jobs').update({status:'needs_review',reason:'Requested callback time was missed; reschedule before dialing'}).eq('id',job.id).eq('status','pending'));processed.push({id:job.id,status:'needs_review'});continue;}
  const fresh=check(await client.from('prephub_followup_settings').select('*').eq('id',true).single());if(!fresh.callbacks_enabled||fresh.workflow_paused)break;
  const claimed=check(await client.from('prephub_followup_jobs').update({status:'working',updated_at:new Date(now).toISOString(),attempts:job.attempts+1}).eq('id',job.id).eq('status','pending').select('id'));if(!claimed.length)continue;
  try{
   const [person,task,owner]=await Promise.all([client.from('prephub_leads').select('*').eq('id',job.lead_id).single(),client.from('prephub_followup_jobs').select('admin_paused,task_owner').eq('lead_id',job.lead_id).eq('task_kind','preparation').maybeSingle(),client.from('manager_members').select('user_id,role,active').eq('user_id',job.evidence.requested_by).eq('active',true).single()]);const lead=check(person),preparation=check(task),member=check(owner);
   if(member.role!=='owner'||preparation?.admin_paused||preparation&&preparation.task_owner!=='Daisy')throw Error('Callback requires owner review; task paused or reassigned');
   const active=check(await client.from('daisy_crm_actions').select('id').eq('lead_id',lead.id).eq('kind','call').in('status',['executing','submitted']));if(active.length){check(await client.from('prephub_followup_jobs').update({status:'pending',reason:'Waiting for active call to finish'}).eq('id',job.id));continue;}
   const script=check(await client.from('daisy_call_scripts').select('*').eq('script_number',40).eq('direction','outbound').is('archived_at',null).is('deleted_at',null).single());
   const sequence=await prepareScriptSequence(client,script,lead),context={...await preparationContext(client,lead),prior_conversations:await priorConversations(client,lead.id)},stamp=new Date().toISOString(),actionId=crypto.randomUUID();
   const action=check(await client.from('daisy_crm_actions').insert({id:actionId,created_by:member.user_id,lead_id:lead.id,kind:'call',status:'draft',reason:'Client-confirmed scheduled callback',payload:{call_mode:'prephub_followup',conversation_mode:'follow_up',content:validatedContent('call',sequence.content),script_id:sequence.sources[0].id,script_version:sequence.sources[0].version,script_sources:sequence.sources,preparation_areas:sequence.areas,preparation_sections:sequence.sections||[],preparation_context:{...context,scheduled_callback:{source_action_id:job.evidence.source_action_id||null,due_at:job.due_at,request_quote:job.evidence.request_quote}},lead_updated_at:lead.updated_at,finalized_at:stamp,...((job.evidence.relative_seconds||job.evidence.client_selected_time)?{owner_override:{authorized_by:member.user_id,authorized_at:stamp,source:'client_confirmed_callback_time',reason:job.evidence.request_quote,rules:['contact_hours']}}:{}),client_callback_job_id:job.id,recipient:{public_id:lead.lead_id,name:lead.first_name+' '+lead.last_name,phone:lead.phone,email:lead.email}},before_value:{value:null}}).select('*').single());
   check(await client.from('prephub_followup_jobs').update({review_action_id:action.id}).eq('id',job.id).eq('status','working'));
   const result=await executeAction(client,member,action.id);if(!result.ok)throw Error(result.error||'Callback blocked by current contact controls');
   check(await client.from('prephub_followup_jobs').update({status:'submitted',provider_id:result.action.provider_id,reason:'Callback submitted; conversation outcome pending',updated_at:stamp}).eq('id',job.id).eq('status','working'));processed.push({id:job.id,status:'submitted'});
  }catch(e){check(await client.from('prephub_followup_jobs').update({status:'needs_review',reason:e instanceof Error?e.message:'Callback dispatch unconfirmed',updated_at:new Date().toISOString()}).eq('id',job.id).eq('status','working'));processed.push({id:job.id,status:'needs_review'});}
 }
 return {callbacks_enabled:true,processed};
}
