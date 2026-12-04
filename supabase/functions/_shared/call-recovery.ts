import {renderDpaEmail,dpaEmailParagraphs} from "../../../manager/dpa-email-brand.mjs";
import {dpaEmailPublisher,dpaUnsubscribeHeaders} from "./dpa-email-publisher.ts";
import {normalizeDirectPhone} from './direct-number.ts';
import {executeAction} from './crm-actions.ts';
const checked=(r:any)=>{if(r.error)throw Error(r.error.message||'Recovery storage unavailable');return r.data;};
export const RECOVERY_TEMPLATE_KEY='call_disconnect_recovery';
export async function recoveryId(root:string,kind:string){const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('daisy-disconnect:'+root+':'+kind)));bytes[6]=(bytes[6]&15)|80;bytes[8]=(bytes[8]&63)|128;const s=[...bytes.slice(0,16)].map(n=>n.toString(16).padStart(2,'0')).join('');return s.slice(0,8)+'-'+s.slice(8,12)+'-'+s.slice(12,16)+'-'+s.slice(16,20)+'-'+s.slice(20);}
export function recoveryEmail(template:any,name:string){const content=template.content||{},fill=(s:string)=>String(s||'').replace(/\{first_name\}/g,name||'there');return {subject:fill(content.subject),text:fill(content.body)};}
export async function recoverDisconnectedCall(client:any,body:any,deps={execute:executeAction}){
 const source=checked(await client.from('daisy_crm_actions').select('*').eq('id',body.action_id).eq('kind','call').single()),r=source.result||{},p=source.payload||{};
 if(!['completed','failed','no-answer','busy'].includes(r.call_status)||!(p.disconnect_recovery_policy===1||r.disconnect_recovery_requested?.policy===1)||r.owner_ended_call||r.normal_end_requested||r.recovery_checkpoint?.stage==='wrapup'||r.duration_wrapup||r.outcome||r.stop_calls||r.callback_schedule?.scheduled)return {ok:true,skipped:'Not an unexpected disconnect'};
 if(!r.disconnect_recovery_requested)return {ok:true,skipped:'No recovery requested by caller'};
 const turns=r.transcript||[];
 if(turns.some((t:any)=>t.role==='client'&&/\b(?:stop calling|do not call|don't call|remove me|wrong number|goodbye|bye|hang up|getting off|come back when|come back whenever|return when|have to go|got to go|need to go|can't talk|cannot talk|not interested)\b/i.test(t.text||'')))return {ok:true,skipped:'Client ended the conversation'};
 const retry=p.disconnect_recovery?.attempt===1,root=retry?p.disconnect_recovery.root_action_id:source.id;
 if(!/^[a-f0-9-]{36}$/i.test(root)||(!retry&&(!r.recovery_checkpoint||r.call_status==='failed'&&!turns.some((t:any)=>t.role==='client'&&String(t.text||'').trim())||!['completed','failed'].includes(r.call_status))))return {ok:true,skipped:'No established conversation to resume'};
 if(Date.now()-Date.parse(source.executed_at||source.created_at)>35*60000)return {ok:true,skipped:'Recovery window expired'};
 const owner=checked(await client.from('manager_members').select('user_id,role,active').eq('user_id',source.created_by).eq('active',true).single());if(owner.role!=='owner')throw Error('Active source owner required');
 const config=checked(await client.from('prephub_followup_settings').select('workflow_paused').eq('id',true).single());if(config.workflow_paused)return {ok:true,skipped:'Workflow paused'};
 let lead:any=null;if(source.lead_id){lead=checked(await client.from('prephub_leads').select('*').eq('id',source.lead_id).single());const op=checked(await client.from('lead_operations').select('archived_at,deleted_at').eq('lead_id',source.lead_id).maybeSingle()),pref=checked(await client.from('prephub_contact_preferences').select('call_paused,email_paused').eq('lead_id',source.lead_id).maybeSingle()),task=checked(await client.from('prephub_followup_jobs').select('admin_paused,task_owner').eq('lead_id',source.lead_id).eq('task_kind','preparation').maybeSingle());if(op?.archived_at||op?.deleted_at||pref?.call_paused||retry&&pref?.email_paused||task?.admin_paused||task&&task.task_owner!=='Daisy')return {ok:true,skipped:'Contact inactive, paused or reassigned'};if(normalizeDirectPhone(lead.phone)!==normalizeDirectPhone(p.recipient?.phone||''))return {ok:true,skipped:'Phone changed; review required'};}
 if(p.worklist_run_id){const run=checked(await client.from('daisy_worklist_runs').select('state').eq('id',p.worklist_run_id).eq('created_by',source.created_by).maybeSingle());if(run?.state?.status!=='running')return {ok:true,skipped:'Worklist stopped; finish current call only'};}
 const id=await recoveryId(root,retry?'email':'call');
 const prior=checked(await client.from('daisy_crm_actions').select('*').eq('id',id).maybeSingle());if(prior){if(!retry)return prior.status==='draft'?await deps.execute(client,owner,id,'One reconnect attempt for the interrupted owner-authorized call'):{ok:true,duplicate:true,action:prior};if(prior.status==='completed')return {ok:true,duplicate:true,action:prior};if(prior.status==='executing'&&Date.now()-Date.parse(prior.updated_at)<30000)throw Error('Recovery email submission in progress');if(!['draft','executing','needs_review'].includes(prior.status))return {ok:true,duplicate:true};}
 const stamp=new Date().toISOString();let action:any;
 if(!retry){
  const payload={...p,conversation_mode:'follow_up',immediate_owner_command:true,finalized_at:stamp,lead_updated_at:lead?.updated_at||p.lead_updated_at,disconnect_recovery:{root_action_id:root,source_action_id:source.id,attempt:1,checkpoint:r.recovery_checkpoint},preparation_context:{...(p.preparation_context||{}),prior_conversations:[{action_id:source.id,transcript:turns.slice(-32),client_reported_tax_years:r.client_reported_tax_years}],disconnect_resume:true},owner_override:{authorized_by:source.created_by,authorized_at:stamp,source:'owner_approved_disconnect_recovery',reason:'One immediate reconnection attempt after unexpected disconnect',rules:['contact_hours','contact_spacing','weekly_frequency']}};
  for(const key of ['workflow_job_id','workflow_task_version','client_callback_job_id','owner_request_id','intake_call_job_id'])delete payload[key];
  action={id,created_by:source.created_by,lead_id:source.lead_id,kind:'call',status:'draft',reason:'One reconnect attempt; resume interrupted conversation',payload,before_value:{value:null}};
 }else{
  if(!lead?.email||String(lead.email).toLowerCase()!==String(p.recipient?.email||'').toLowerCase())return {ok:true,skipped:'No verified email on this call recipient'};
  const template=checked(await client.from('prephub_outreach_scripts').select('*').eq('script_key',RECOVERY_TEMPLATE_KEY).eq('channel','email').not('approved_at','is',null).order('version',{ascending:false}).limit(1).single()),email=recoveryEmail(template,lead.first_name);
  action={id,created_by:source.created_by,lead_id:source.lead_id,kind:'email',status:'draft',reason:'Reconnect attempt ended; send callback details once',payload:{recipient:p.recipient,content:{subject:email.subject,body:email.text},disconnect_recovery:{root_action_id:root,source_action_id:source.id,attempt:1},email_template_id:template.id,email_template_version:template.version},before_value:null};
 }
 if(prior)action=prior;const inserted=prior?[prior]:checked(await client.from('daisy_crm_actions').upsert(action,{onConflict:'id',ignoreDuplicates:true}).select('*'));if(!inserted.length)return {ok:true,duplicate:true};
 if(!retry)return await deps.execute(client,owner,id,'Continue the interrupted owner-authorized call with one recovery attempt');
 const claimStamp=new Date(Math.max(Date.now(),Date.parse(prior?.updated_at||'')+1||0)).toISOString();let claim=client.from('daisy_crm_actions').update({status:'executing',executed_at:action.executed_at||stamp,updated_at:claimStamp}).eq('id',id).eq('status',prior?.status||'draft');if(prior)claim=claim.eq('updated_at',prior.updated_at);const claimed=checked(await claim.select('id'));if(!claimed.length)return {ok:true,duplicate:true};
 const key=Deno.env.get('RESEND_API_KEY');if(!key)throw Error('Recovery email provider not configured');const content=action.payload.content;
 const publisher=await dpaEmailPublisher(client,lead.email);
 const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'daisy-recovery-'+root},body:JSON.stringify({from:'DPA Help Center <ready@mail.dpahelpcenter.com>',reply_to:'help@dpahelpcenter.com',to:[lead.email],subject:content.subject,text:content.body,html:renderDpaEmail({...publisher,title:content.subject,bodyHtml:dpaEmailParagraphs(content.body)+'<p><a href="tel:+18333028953">Call 1-833-302-8953</a></p>'}),headers:dpaUnsubscribeHeaders(publisher.unsubscribeUrl)}),signal:AbortSignal.timeout(20000)});const sent=await response.json();if(!response.ok||!sent.id)throw Error('Recovery email acceptance not confirmed');
 checked(await client.from('daisy_crm_actions').update({status:'completed',provider_id:sent.id,result:{summary:'Reconnect email accepted by provider; no more automatic call attempts'},updated_at:new Date().toISOString()}).eq('id',id).eq('status','executing'));
 checked(await client.from('lead_communications').upsert({id,lead_id:source.lead_id,channel:'email',direction:'outbound',provider:'resend',template_key:RECOVERY_TEMPLATE_KEY,subject:content.subject,summary:content.body,status:'sent',provider_message_id:sent.id,metadata:{daisy_action_id:id,recovery_root_action_id:root,script_id:action.payload.email_template_id},occurred_at:stamp},{onConflict:'id'}));return {ok:true,email_sent:true,action_id:id};
}

// A worklist must finish the one reconnection before moving to another lead.
export async function recoveryActionForQueue(client:any,source:any,deps={recover:recoverDisconnectedCall}){
 if(source.payload?.disconnect_recovery||source.result?.disconnect_recovery_requested?.operation!=='call')return source;
 const id=await recoveryId(source.id,'call');
 let retry=checked(await client.from('daisy_crm_actions').select('*').eq('id',id).maybeSingle());
 if(!retry||retry.status==='draft'){const result=await deps.recover(client,{action_id:source.id});if(result.blocked)return source;retry=checked(await client.from('daisy_crm_actions').select('*').eq('id',id).maybeSingle());}
 return retry||source;
}
