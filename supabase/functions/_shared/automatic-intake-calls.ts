import {intakeCheck as check} from './intake-call-policy.ts';
const JOBS='daisy_intake_call_jobs';
const stamp=()=>new Date().toISOString();

// Web intake records consent. The guarded PREPHUB worker owns live scheduling.
export async function enqueueIntakeCall(_client:any,_leadId:string):Promise<{status:string,job_id:string|null}>{
 return {status:'disabled',job_id:null};
}
export async function runIntakeCalls(_client:any,_jobId?:string){
 return {ok:true,paused:true,processed:[]};
}
export async function recordIntakeCallResult(client:any,actionId:string,status:string){
 const action=check(await client.from('daisy_crm_actions').select('*').eq('id',actionId).single()),jobId=action.payload?.intake_call_job_id;if(!jobId||!['completed','no-answer','busy','failed','canceled'].includes(status))return {skipped:true};
 const job=check(await client.from(JOBS).select('*').eq('id',jobId).single());if(job.action_id!==action.id||job.lead_id!==action.lead_id)throw Error('Intake call result identity mismatch');
 check(await client.from(JOBS).update({status:'completed',reason:'Provider result: '+status,updated_at:stamp()}).eq('id',job.id));
 return {completed:true};
}
