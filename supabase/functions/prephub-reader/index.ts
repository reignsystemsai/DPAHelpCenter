// Reads one uploaded file and returns only the facts PREPHUB needs. Called when a file finishes uploading.
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { adminId, adminLead } from '../_shared/prephub-admin.ts';
import { clean, prompt, READ, schema, tidy } from '../_shared/prephub-reader.mjs';
import { decide, prompt as lookPrompt, schema as lookSchema } from '../_shared/prephub-review.mjs';

const origins=new Set(['https://www.dpahelpcenter.com','https://dpahelpcenter.com']),DAY_LEAD=60,DAY_ALL=600;
const uuid=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
class Problem extends Error{constructor(message:string,public code=400){super(message);}}

Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin')||'',headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':origins.has(origin)?origin:'https://www.dpahelpcenter.com','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&!origins.has(origin))return reply({error:'This origin is not allowed.'},403);
 if(req.method==='OPTIONS')return new Response('ok',{headers});if(req.method!=='POST')return reply({error:'Use POST.'},405);
 try{
  const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');if(!token)throw new Problem('Sign in first.',401);
  const auth=await db.auth.getUser(token);if(auth.error||!auth.data.user)throw new Problem('Sign in first.',401);
  const raw=await req.text();if(raw.length>60000)throw new Problem('That request is too large.');let body:any;try{body=JSON.parse(raw);}catch{throw new Problem('That request did not read.');}
  // Same three ways in as the document packet: the client, the person they're buying with, or the owner's back end.
  let uid=auth.data.user.id,leadKey=clean(body.lead_id,100);
  if(adminId(body.share)){const a=await adminLead(db,uid,body.share);if(!a?.user_id)throw new Problem('You don’t have access to this PREPHUB.',403);uid=a.user_id;leadKey=a.lead_id;}
  else if(body.share){const s=uuid(body.share)?await db.from('prephub_shares').select('owner_id').eq('id',body.share).eq('member_id',uid).eq('role','co').eq('status','on').maybeSingle():{data:null,error:null};if(s.error)throw s.error;if(!s.data)throw new Problem('You don’t have access to this PREPHUB anymore.',403);uid=s.data.owner_id;}
  let q=db.from('prephub_leads').select('id').eq('user_id',uid);if(leadKey)q=q.eq('lead_id',leadKey);const lead=await q.order('created_at',{ascending:false}).limit(1).maybeSingle();if(lead.error)throw lead.error;if(!lead.data)throw new Problem('No PREPHUB is connected to this account.',404);const leadId=lead.data.id;

  if(body.action==='list'){const r=await db.from('prephub_reads').select('document_id,facts').eq('lead_id',leadId);if(r.error)throw r.error;return reply({reads:Object.fromEntries(r.data.map((x:any)=>[x.document_id,x.facts]))});}
  // Every document together, before the buyer is asked anything.
  if(body.action==='review'){
<<<<<<< HEAD
   const qs=(Array.isArray(body.questions)?body.questions:[]).slice(0,20).filter((x:any)=>Array.isArray(x)).map((x:any)=>[clean(x[0],120),clean(x[1],600)]),none={known:[],settled:[],clue:[],ask:[]},test=adminId(body.share)&&body.test===true&&Array.isArray(body.facts);
   let facts:any[],docIds:string[]=[];if(test)facts=body.facts.slice(0,40);else{const r=await db.from('prephub_reads').select('document_id,facts').eq('lead_id',leadId).order('document_id').limit(80);if(r.error)throw r.error;const ids=new Set((Array.isArray(body.ids)?body.ids:[]).filter(uuid));const mine=r.data.filter((x:any)=>ids.has(x.document_id));docIds=mine.map((x:any)=>x.document_id);facts=mine.map((x:any)=>{const {hash:_,...f}=x.facts||{};return f;});}
   if(!facts.length)return reply({review:none});
   const told=JSON.stringify(body.told||{}).slice(0,900),sum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([READ,3,facts,qs,told]))))).map(b=>b.toString(16).padStart(2,'0')).join('');
=======
   const qs=(Array.isArray(body.questions)?body.questions:[]).slice(0,20).filter((x:any)=>Array.isArray(x)).map((x:any)=>[clean(x[0],120),clean(x[1],600)]),none={known:[],settled:[],ask:[]},test=adminId(body.share)&&body.test===true&&Array.isArray(body.facts);
   let facts:any[],docIds:string[]=[];if(test)facts=body.facts.slice(0,40);else{const r=await db.from('prephub_reads').select('document_id,facts').eq('lead_id',leadId).order('document_id').limit(80);if(r.error)throw r.error;const ids=new Set((Array.isArray(body.ids)?body.ids:[]).filter(uuid));const mine=r.data.filter((x:any)=>ids.has(x.document_id));docIds=mine.map((x:any)=>x.document_id);facts=mine.map((x:any)=>{const {hash:_,...f}=x.facts||{};return f;});}
   if(!facts.length)return reply({review:none});
   const told=JSON.stringify(body.told||{}).slice(0,900),sum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([READ,1,facts,qs,told]))))).map(b=>b.toString(16).padStart(2,'0')).join('');
>>>>>>> origin/release/network-manager-live
   const had=test?{data:null,error:null}:await db.from('prephub_reviews').select('hash,result,runs,day').eq('lead_id',leadId).maybeSingle();if(had.error)throw had.error;if(had.data?.hash===sum)return reply({review:had.data.result});
   const today=new Date().toISOString().slice(0,10),runs=had.data?.day===today?had.data.runs:0,ai0=Deno.env.get('PREPHUB_READER_KEY');if(!ai0||runs>=25)return reply({review:had.data?.result||none,off:true});
   const model=Deno.env.get('PREPHUB_READER_MODEL')||'claude-sonnet-5-6',ask=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'content-type':'application/json','x-api-key':ai0,'anthropic-version':'2023-06-01'},signal:AbortSignal.timeout(75000),body:JSON.stringify({model,max_tokens:3000,system:lookPrompt,output_config:{format:{type:'json_schema',schema:lookSchema}},messages:[{role:'user',content:`Today: ${today}\nWhat they told us: ${told}\nDocuments:\n${facts.map((f,i)=>`doc ${i+1}: ${JSON.stringify(f)}`).join('\n')}\nQuestions we are about to ask:\n${qs.map((q:any)=>`${q[0]} | ${q[1]}`).join('\n')||'none'}`}]})});
   const o=await ask.json().catch(()=>null);if(!ask.ok||o?.stop_reason!=='end_turn'){console.error('review',ask.status,o?.error?.type||o?.stop_reason);return reply({review:had.data?.result||none,retry:true});}
   let out:any;try{out=decide(JSON.parse((o.content||[]).filter((x:any)=>x.type==='text').map((x:any)=>x.text).join('')),{docs:facts.length,open:qs.map((q:any)=>q[0])});}catch{return reply({review:none,retry:true});}
<<<<<<< HEAD
   if(!test)for(const l of [out.known,out.settled,out.clue,out.ask])for(const a of l)a.docs=a.docs.map((n:number)=>docIds[n-1]);
=======
   if(!test)for(const l of [out.known,out.settled,out.ask])for(const a of l)a.docs=a.docs.map((n:number)=>docIds[n-1]);
>>>>>>> origin/release/network-manager-live
   if(!test){const k=await db.from('prephub_reviews').upsert({lead_id:leadId,hash:sum,result:out,model,runs:runs+1,day:today,created_at:new Date().toISOString()});if(k.error)throw k.error;}
   return reply({review:out});
  }
  if(body.action!=='read'||!uuid(body.id))throw new Problem('Choose a saved file.');
  const done=await db.from('prephub_reads').select('facts').eq('document_id',body.id).eq('lead_id',leadId).maybeSingle();if(done.error)throw done.error;
  // A file read before the reader learned more gets read one more time. If that fails, what we had still counts.
  const was=done.data?.facts||null;if(was?.v===READ)return reply({facts:done.data.facts});

  const key=Deno.env.get('PREPHUB_READER_KEY');if(!key)return reply({facts:was,off:true});
  const since=new Date(Date.now()-864e5).toISOString(),[mine,all]=await Promise.all([db.from('prephub_reads').select('document_id',{count:'exact',head:true}).eq('lead_id',leadId).gte('created_at',since),db.from('prephub_reads').select('document_id',{count:'exact',head:true}).gte('created_at',since)]);
  if(mine.error||all.error)throw mine.error||all.error;if((mine.count||0)>=DAY_LEAD||(all.count||0)>=DAY_ALL)return reply({facts:was,busy:true});

  let file:any=null,bucket='prephub-documents',source='document',hint='';
  const d=await db.from('prephub_documents').select('storage_path,mime_type,category,checksum').eq('id',body.id).eq('user_id',uid).eq('state','saved').maybeSingle();if(d.error)throw d.error;file=d.data;
  if(!file){const r=await db.from('prephub_credit_reports').select('storage_path,bureau').eq('id',body.id).eq('lead_id',leadId).maybeSingle();if(r.error)throw r.error;if(r.data){bucket='prephub-credit-reports';source='report';hint=r.data.bureau;file={...r.data,mime_type:/\.pdf$/i.test(r.data.storage_path)?'application/pdf':/\.png$/i.test(r.data.storage_path)?'image/png':'image/jpeg'};}}
  if(!file)throw new Problem('That file is not in this PREPHUB.',404);
  const link=await db.storage.from(bucket).createSignedUrl(file.storage_path,300);if(link.error)throw link.error;

  const model=Deno.env.get('PREPHUB_READER_MODEL')||'claude-sonnet-5-6';
  const ai=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'content-type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01'},signal:AbortSignal.timeout(140000),body:JSON.stringify({model,max_tokens:6000,system:prompt,output_config:{format:{type:'json_schema',schema}},messages:[{role:'user',content:[{type:file.mime_type==='application/pdf'?'document':'image',source:{type:'url',url:link.data.signedUrl}},{type:'text',text:'Read this file. Return only what it shows.'}]}]})});
  const out=await ai.json().catch(()=>null);if(!ai.ok){console.error('reader',ai.status,out?.error?.type);return reply({facts:was,retry:ai.status===429||ai.status>=500});}
  if(out.stop_reason!=='end_turn')return reply({facts:was});
  let facts:any;try{facts=tidy(JSON.parse((out.content||[]).filter((x:any)=>x.type==='text').map((x:any)=>x.text).join('')));}catch{return reply({facts:was});}
  if(file.checksum)facts.hash=file.checksum;if(hint&&!facts.bureau)facts.bureau=hint;
  const saved=await db.from('prephub_reads').upsert({document_id:body.id,lead_id:leadId,source,facts,model,tokens_in:out.usage?.input_tokens||0,tokens_out:out.usage?.output_tokens||0});if(saved.error)throw saved.error;
  return reply({facts});
 }catch(e){if(e instanceof Problem)return reply({error:e.message},e.code);console.error('reader',(e as any)?.code||(e as Error)?.name);return reply({error:'We couldn’t read that file right now.'},500);}
});
