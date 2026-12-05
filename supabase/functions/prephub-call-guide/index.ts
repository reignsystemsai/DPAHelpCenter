import {savedTaxStatus,normalizeTaxDraft,liveTaxStatus} from '../_shared/prephub-tax-status.ts';
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.112.3';
import {normalizePresence,navigationStatus,recentTaxYears} from '../_shared/prephub-guide.ts';
import {buildPreparationPlan,loadPreparationEvidence} from '../_shared/preparation-plan.ts';
const origins=['https://www.dpahelpcenter.com','https://dpahelpcenter.com'];
const equal=(a:string,b:string)=>{let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;};
const phoneDigits=(value:unknown)=>String(value||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'',headers:Record<string,string>={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
 if(origins.includes(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'});
 const reply=(v:any,status=200)=>new Response(JSON.stringify(v),{status,headers});
 if(origin&&!origins.includes(origin))return reply({error:'Origin not allowed'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'POST required'},405);
 try{
 const raw=await req.text();if(raw.length>6000)return reply({error:'Request too large'},413);const body=JSON.parse(raw);
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 let lead:any;
 if(body.action==='presence'){
 const token=(req.headers.get('authorization')||'').replace(/^Bearer /i,'');const auth=await db.auth.getUser(token);
 if(auth.error||!auth.data.user)return reply({error:'Sign in required'},401);
 let query=db.from('prephub_leads').select('id,user_id').eq('user_id',auth.data.user.id);if(body.lead_id)query=query.eq('lead_id',String(body.lead_id).slice(0,100));
 const found=await query.order('created_at',{ascending:false}).limit(1).maybeSingle();if(found.error)throw found.error;if(!found.data)return reply({error:'Account profile not found'},404);lead=found.data;
 const metadata={...normalizePresence(body),tax_draft:body.tab==='taxes'?normalizeTaxDraft(body.tax_draft,recentTaxYears()):null};const saved=await db.from('prephub_page_presence').upsert({...metadata,lead_id:lead.id,user_id:auth.data.user.id,seen_at:new Date().toISOString()},{onConflict:'lead_id,session_id'});if(saved.error)throw saved.error;
 return reply({saved:true});
 }
 if(!['read','outbound_snapshot','authorize_outbound','queue_login_text','queue_application_followup'].includes(body.action))return reply({error:'Unsupported action'},400);
 const expected=Deno.env.get('HELUX_API_KEY')||'',key=req.headers.get('x-helux-key')||'';
 if(!expected||!key||!equal(expected,key))return reply({error:'Caller authentication required'},401);
 if(body.action==='queue_login_text'){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(String(body.action_id||'')))return reply({queued:false},400);
  const {data,error}=await db.rpc('prephub_daisy_queue_login_text',{p_action:body.action_id});
  return reply({queued:!error&&data===true},error?503:200);
 }
 if(body.action==='queue_application_followup'){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(String(body.action_id||''))
     ||!['sms','email','owner'].includes(body.channel))return reply({queued:false},400);
  const {data,error}=await db.rpc('prephub_daisy_application_followup',{p_action:body.action_id,p_channel:body.channel});
  return reply({queued:!error&&data===true},error?503:200);
 }
 if(body.action==='authorize_outbound'){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(String(body.action_id||'')))return reply({allowed:false},400);
  const phone=phoneDigits(body.phone);
  if(!/^[2-9]\d{9}$/.test(phone))return reply({allowed:false},400);
  if(body.owner_test===true){
   if(phone!=='6892828783')return reply({allowed:false},403);
   const proof=await db.rpc('daisy_authorize_owner_test_call',{p_action:body.action_id,p_phone:'+1'+phone});
   if(proof.error)return reply({allowed:false},503);
   return reply(proof.data===true?{allowed:true,owner_test:true}:{allowed:false});
  }
  const {data,error}=await db.rpc('prephub_provider_dispatch_allowed',{p_action:body.action_id,p_phone:'+1'+phone});
  if(error)return reply({allowed:false},503);
  return reply({allowed:data===true});
 }
 if(body.action==='outbound_snapshot'){
  const phone=phoneDigits(body.phone);
  if(!/^[2-9]\d{9}$/.test(phone))return reply({error:'Valid recipient phone required'},400);
  const fields='id,phone,user_id,claimed_at,current_readiness_score';
  let query=db.from('prephub_leads').select(fields);
  if(body.lead_id)query=query.eq('lead_id',String(body.lead_id).slice(0,100));
  else {
   const [area,exchange,line]=[phone.slice(0,3),phone.slice(3,6),phone.slice(6)];
   query=query.in('phone',[phone,'1'+phone,'+1'+phone,area+'-'+exchange+'-'+line,'('+area+') '+exchange+'-'+line]);
  }
  const found=await query.limit(2);
  if(found.error)throw found.error;
  if(found.data.length!==1||phoneDigits(found.data[0].phone)!==phone)return reply({error:'No unique PREPHUB record'},404);
  const person=found.data[0];
  const [operation,presence,section,account,sms,email,application]=await Promise.all([
   db.from('lead_operations').select('archived_at,deleted_at,purging_at,app_started,department_status').eq('lead_id',person.id).maybeSingle(),
   db.from('prephub_page_presence').select('seen_at').eq('lead_id',person.id).order('seen_at',{ascending:false}).limit(1).maybeSingle(),
   db.from('preparation_tasks').select('task_key').eq('lead_id',person.id).eq('completed',false).order('position').order('task_key').limit(1).maybeSingle(),
   person.user_id ? db.auth.admin.getUserById(person.user_id) : Promise.resolve(null),
   db.rpc('prephub_daisy_can_text',{p_lead:person.id,p_phone:'+1'+phone}),
   db.rpc('prephub_audit_allowed_email',{p_lead:person.id}),
   db.from('prephub_applications').select('lead_id').eq('lead_id',person.id).maybeSingle(),
  ]);
  if(operation.error||presence.error||section.error||application.error)throw operation.error||presence.error||section.error||application.error;
  if(operation.data?.archived_at||operation.data?.deleted_at||operation.data?.purging_at)return reply({error:'Inactive PREPHUB record'},404);
  const lastLogin=account?.data?.user?.last_sign_in_at||null;
  const signedIn=!!(lastLogin||person.claimed_at||presence.data?.seen_at);
  return reply({logged_in:signedIn?true:account?.error?null:false,last_login_at:lastLogin,
   current_score:person.current_readiness_score,sms_allowed:!sms.error&&sms.data===true,email_allowed:!email.error&&email.data===true,
   application_started:operation.data?.app_started===true||!!application.data,
   doug_connected:!!operation.data?.department_status?.prep_fields?.doug_connected_at,next_section:section.data?.task_key||null});
 }
 const found=await db.from('prephub_leads').select('id,user_id,focus_areas,credit_score,claimed_at,initial_readiness_score,credit_plan_request,household_income,employment_history,tax_return_history').eq('lead_id',String(body.lead_id||'').slice(0,100)).maybeSingle();if(found.error)throw found.error;if(!found.data)return reply({error:'Call profile not found'},404);lead=found.data;
 const [presence,book,workspace]=await Promise.all([db.from('prephub_page_presence').select('tab,panel,visible,seen_at,tax_draft').eq('lead_id',lead.id).gte('seen_at',new Date(Date.now()-45000).toISOString()).order('seen_at',{ascending:false}),db.from('prephub_credit_workbooks').select('updated_at,readiness:content->credit_inputs->prepHubReadiness,tax_preparation:content->credit_inputs->taxPreparation').eq('lead_id',lead.id).maybeSingle(),db.from('prephub_document_workspaces').select('content').eq('user_id',lead.user_id).eq('lead_id',lead.id).maybeSingle()]);
 if(presence.error||book.error||workspace.error)throw presence.error||book.error||workspace.error;
 const readiness=book.data?.readiness||{},evidence=await loadPreparationEvidence(db,[lead.id],[lead]);
 const plan=buildPreparationPlan(lead,{preparation_area:'Preparation review',task_title:''},evidence.workbooks[0],evidence.reports,evidence.documents,evidence.access[0]);
 const publicAreas:Record<string,string>={'Income / DTI':'DTI','My Documents':'Documents'};
 const areas=plan.journey.remaining_areas.map((a:string)=>publicAreas[a]||a);
 const savedTax=savedTaxStatus(book.data,recentTaxYears(),workspace.data?.content?.people);
 const rawCredit=lead.credit_plan_request,creditRequest=rawCredit&&['self','review','full','sweep'].includes(rawCredit.plan_key)?{plan_key:rawCredit.plan_key,status:rawCredit.status==='follow_up_needed'?'follow_up_needed':'unknown',requested_at:rawCredit.requested_at||null,payment_status:'not_collected'}:null;
 return reply({...navigationStatus(areas,presence.data||[]),tax_years:recentTaxYears(),credit_plan_request:creditRequest,client_record:{source:'Client-reported CRM intake, not lender or IRS verification',credit_score:lead.credit_score??null,household_income:lead.household_income??null,employment_history:lead.employment_history??null,tax_return_history:lead.tax_return_history??null},journey:plan.journey,next_action:plan.next_action,steps:plan.steps,tax_progress:savedTax,live_tax_progress:liveTaxStatus(presence.data||[],savedTax),saved_progress:{total:Number.isInteger(readiness.total)&&readiness.total>=0&&readiness.total<=100?readiness.total:null,updated_at:book.data?.updated_at||null,sections:Object.fromEntries(['credit','income','employment','taxes'].map(k=>[k,{assessed:readiness.assessed?.[k]===true,contribution:readiness.sections?.[k]===25?25:0}]))},evidence_note:'Saved preparation assessment, not lender approval. Document completion does not prove taxes filed.'});
 }catch{return reply({error:'Page status unavailable; ask the client what page heading they see.'},400);}
});
