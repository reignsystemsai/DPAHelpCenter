import {recordIntakeCallResult} from '../_shared/automatic-intake-calls.ts';
import {scheduleClientCallback} from '../_shared/callback-scheduler.ts';
import {syncCallWorkflow} from '../_shared/preparation-workflow.ts';
import {archiveRecording} from '../_shared/call-history.ts';
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {db} from '../_shared/prephub-data.ts';
import {applyCallResult} from '../_shared/action-results.ts';
async function signature(key:string,value:string){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);return [...new Uint8Array(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
const same=(a:string,b:string)=>{let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;};
Deno.serve(async req=>{const json=(v:any,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});if(req.method!=='POST')return json({error:'POST required'},405);try{if(Number(req.headers.get('content-length'))>4000000)return json({error:'Request too large'},413);const raw=await req.text();if(raw.length>4000000)return json({error:'Request too large'},413);const time=req.headers.get('x-helux-timestamp')||'',provided=req.headers.get('x-helux-signature')||'',key=Deno.env.get('HELUX_API_KEY')||'';if(!key||!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>300000||!same(provided,await signature(key,time+'.'+raw)))return json({error:'Unauthorized'},401);const client=db(),body=JSON.parse(raw);try{await sweepOwnerSummaries(client);}catch(e){console.error('Owner summary sweep failed',(e as Error).message);}if(body.action==='schedule_callback')return json(await scheduleClientCallback(client,body));const saved=await applyCallResult(client,body);try{await textOwnerSummary(client,body);}catch(e){console.error('Owner summary text failed',(e as Error).message);}if(['completed','no-answer','busy','failed','canceled'].includes(body.status)){const call=await client.from('daisy_crm_actions').select('payload').eq('id',body.action_id).single();if(call.error)throw call.error;if(call.data?.payload?.client_callback_job_id){const job=await client.from('prephub_followup_jobs').update({status:body.status==='completed'?'completed':'needs_review',reason:body.status==='completed'?'Callback completed; review recorded outcome':'Callback unsuccessful; review before any retry',updated_at:new Date().toISOString()}).eq('id',call.data.payload.client_callback_job_id).eq('task_kind','callback');if(job.error)throw job.error;}}await syncCallWorkflow(client,body.action_id);await recordIntakeCallResult(client,body.action_id,body.status);if(body.recording_status==='completed'){const item=await client.from('daisy_crm_actions').select('*').eq('id',body.action_id).single();if(item.error)throw item.error;await archiveRecording(client,item.data);}return json(saved);}catch(e){console.error('Manager call result failed',e instanceof Error?e.message:'Unknown');return json({error:'Call result not saved; retry callback'},500);}});

// Doug's own direct calls (Manager or Helix): text him Daisy's notes once the call ends. One text per call.
async function textOwnerSummary(client:any,body:any){
 if(!['completed','no-answer','busy','failed','canceled'].includes(body.status))return;
 const a=await client.from('daisy_crm_actions').select('id,kind,lead_id,payload,result').eq('id',body.action_id).single();if(a.error||!a.data)return;
 const c=a.data,p=c.payload||{},r=c.result||{};
 if(c.kind!=='call'||c.lead_id!==null||!(['direct_number','saved_script_phone'].includes(p.call_mode)||p.recipient?.kind==='direct_phone'))return;
 if(r.owner_summary_texted_at)return;
 const bullets=(Array.isArray(r.summary_bullets)?r.summary_bullets:[]).filter((x:any)=>typeof x==='string'&&x.trim());
 const summary=typeof r.summary==='string'&&r.summary.trim()&&r.summary!=='Call queued'?r.summary.trim():'';
 if(body.status==='completed'&&!bullets.length&&!summary)return; // wait for the post-call summary report
 const allowed=await client.rpc('prephub_audit_owner_sms_allowed');if(allowed.error||allowed.data!==true)return;
 const claim=await client.rpc('daisy_owner_summary_text_claim',{p_action:c.id});if(claim.error||claim.data!==true)return;
 const who=String(p.recipient?.name||p.name||p.recipient?.phone||p.phone||'the number').slice(0,60);
 const lines=body.status==='completed'?(bullets.length?bullets:[summary]).slice(0,6).map((x:string)=>'- '+x.trim()):['- '+({'no-answer':'No answer.','busy':'Line was busy.','failed':'Call failed to connect.','canceled':'Call was canceled.'} as any)[body.status]];
 const summaryTo=(await client.rpc('daisy_owner_text_to',{p_action:c.id})).data||'+16892828783';
 const lenderRoleplay=body.status==='completed'&&r.summary_source==='daisy_lender_roleplay'&&summaryTo==='+13055189384'&&p.recipient?.phone==='+13055189384';
 const text=(lenderRoleplay
   ? 'Daisy call to Lender — Lopez file, 1452 Palm Ave\n'+bullets.slice(0,4).map((line:string)=>'• '+line.trim()).join('\n')
   : 'Daisy call to '+who+':\n'+lines.join('\n')).slice(0,1200);
 try{
  const res=await fetch('https://helux-ai-workforce.onrender.com/api/v1/manager/owner-sms',{method:'POST',headers:{'Content-Type':'application/json','x-helux-key':Deno.env.get('HELUX_API_KEY')||''},body:JSON.stringify({body:text,to:summaryTo}),signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('Owner SMS '+res.status);
 }catch(e){await client.rpc('daisy_owner_summary_text_claim',{p_action:c.id,p_release:true});throw e;}
}

// Catch-up: any of Doug's finished direct calls (last 2 hours) whose notes text has not gone out.
async function sweepOwnerSummaries(client:any){const since=new Date(Math.max(Date.now()-7200000,Date.parse('2026-12-13T07:05:00Z'))).toISOString();const q=await client.from('daisy_crm_actions').select('id,result').eq('kind','call').is('lead_id',null).gte('created_at',since).in('status',['completed','needs_review','failed']).order('created_at',{ascending:false}).limit(5);if(q.error)return;for(const r of q.data||[]){const cs=r.result?.call_status;if(r.result?.owner_summary_texted_at||!['completed','no-answer','busy','failed','canceled'].includes(cs))continue;try{await textOwnerSummary(client,{action_id:r.id,status:cs});}catch(e){console.error('Owner summary text failed',(e as Error).message);}}}
