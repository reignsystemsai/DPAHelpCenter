// "Explain it" on a PREPHUB question. Reads what they said, decides the next step, and lets Doug know when it needs a person.
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { adminId, adminLead } from '../_shared/prephub-admin.ts';
import { clean, decide, prompt, schema } from '../_shared/prephub-explain.mjs';

const origins=new Set(['https://www.dpahelpcenter.com','https://dpahelpcenter.com']),DAY_LEAD=40,DAY_ALL=600,INBOX='info@dpahelpcenter.com';
const uuid=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x),esc=(s:string)=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
class Problem extends Error{constructor(message:string,public code=400){super(message);}}

// Doug sees it in his email and in Business Alerts. No text, because those cost money.
async function tell(lead:any,ask:{key:string,question:string},text:string,why:string){
 const name=[lead.first_name,lead.last_name].filter(Boolean).join(' ')||'A client',link='https://www.dpahelpcenter.com/prephub/?admin='+lead.id+'&view=overview',day=new Date().toISOString().slice(0,10),tag=('prephub-explain:'+lead.id+':'+ask.key.replace(/[^a-zA-Z0-9:_-]/g,'-')+':'+day).slice(0,160);
 const a=await db.from('doug_business_alerts').upsert({event_key:tag,kind:'approval_needed',source:'PREPHUB',summary:`${name} explained something that needs you: ${ask.question}`.slice(0,240),next_step:'Open their PREPHUB from the Manager.',sms_status:'logged'},{onConflict:'event_key',ignoreDuplicates:true});if(a.error)console.error('explain alert',a.error.code);
 const key=Deno.env.get('RESEND_API_KEY');if(!key)return !a.error;
 const html=`<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;color:#021124;font-size:16px;line-height:1.5"><p style="color:#D22630;font-weight:700;margin:0">Needs a DPA specialist</p><h2 style="margin:4px 0 18px">${esc(name)}</h2><p><b>We asked:</b><br>${esc(ask.question)}</p><p><b>They said:</b><br>“${esc(text)}”</p><p><b>What to check:</b><br>${esc(why)}</p><p style="margin-top:24px"><a href="${link}" style="background:#D22630;color:#fff;text-decoration:none;font-weight:700;padding:14px 24px;border-radius:12px;display:inline-block">Open their PREPHUB</a></p></div>`;
 const r=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':tag},body:JSON.stringify({from:'DPA Help Center <ready@mail.dpahelpcenter.com>',to:[INBOX],reply_to:lead.email||INBOX,subject:`${name} needs a DPA specialist`,html})}).catch(()=>null);
 if(!r?.ok)console.error('explain email',r?.status);return !a.error||!!r?.ok;
}

Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin')||'',headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':origins.has(origin)?origin:'https://www.dpahelpcenter.com','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&!origins.has(origin))return reply({error:'This origin is not allowed.'},403);
 if(req.method==='OPTIONS')return new Response('ok',{headers});if(req.method!=='POST')return reply({error:'Use POST.'},405);
 try{
  const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');if(!token)throw new Problem('Sign in first.',401);
  const auth=await db.auth.getUser(token);if(auth.error||!auth.data.user)throw new Problem('Sign in first.',401);
  const raw=await req.text();if(raw.length>12000)throw new Problem('That’s too long. Keep it shorter.');let b:any;try{b=JSON.parse(raw);}catch{throw new Problem('That request did not read.');}
  let uid=auth.data.user.id,leadKey=clean(b.lead_id,100),owner=false;
  if(adminId(b.share)){const a=await adminLead(db,uid,b.share);if(!a?.user_id)throw new Problem('You don’t have access to this PREPHUB.',403);uid=a.user_id;leadKey=a.lead_id;owner=true;}
  else if(b.share){const s=uuid(b.share)?await db.from('prephub_shares').select('owner_id').eq('id',b.share).eq('member_id',uid).eq('role','co').eq('status','on').maybeSingle():{data:null,error:null};if(s.error)throw s.error;if(!s.data)throw new Problem('You don’t have access to this PREPHUB anymore.',403);uid=s.data.owner_id;}
  let q=db.from('prephub_leads').select('id,first_name,last_name,email').eq('user_id',uid);if(leadKey)q=q.eq('lead_id',leadKey);const lead=await q.order('created_at',{ascending:false}).limit(1).maybeSingle();if(lead.error)throw lead.error;if(!lead.data)throw new Problem('No PREPHUB is connected to this account.',404);
  const text=clean(b.text,3200),key=clean(b.key,120),question=clean(b.question,500),kind=key.split(':')[0];if(b.action!=='explain'||text.length<4||!/^[a-z0-9]+:/i.test(key)||!question)throw new Problem('Tell us a little first.');
  const options=(Array.isArray(b.options)?b.options:[]).slice(0,8).filter((o:any)=>Array.isArray(o)).map((o:any)=>[clean(o[0],120),clean(o[1],40)]),codes=options.map((o:any)=>o[1]),waiting=(Array.isArray(b.waiting)?b.waiting:[]).slice(0,6).map((x:any)=>clean(x,80)),again=b.again===true,test=owner&&b.test===true;
  const since=new Date(Date.now()-864e5).toISOString(),[mine,all]=await Promise.all([db.from('prephub_workflow_events').select('id',{count:'exact',head:true}).eq('lead_id',lead.data.id).eq('event_type','prephub_explained').gte('created_at',since),db.from('prephub_workflow_events').select('id',{count:'exact',head:true}).eq('event_type','prephub_explained').gte('created_at',since)]);if(mine.error||all.error)throw mine.error||all.error;
  // If the reader is off, busy or down, a person gets it. An explanation never just disappears.
  let got:any=null,out:any;const ai=Deno.env.get('PREPHUB_READER_KEY');
  if(ai&&(mine.count||0)<DAY_LEAD&&(all.count||0)<DAY_ALL){
   const reads=await db.from('prephub_reads').select('facts').eq('lead_id',lead.data.id).limit(60);if(reads.error)throw reads.error;
   const facts=reads.data.map((r:any)=>{const {hash:_,...f}=r.facts||{};return f;});
   try{const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'content-type':'application/json','x-api-key':ai,'anthropic-version':'2023-06-01'},signal:AbortSignal.timeout(45000),body:JSON.stringify({model:Deno.env.get('PREPHUB_READER_MODEL')||'claude-sonnet-5-6',max_tokens:900,system:prompt,output_config:{format:{type:'json_schema',schema}},messages:[{role:'user',content:`Today: ${new Date().toISOString().slice(0,10)}\nThe question: ${question}\nAnswers and their codes: ${options.map((o:any)=>`${o[0]} = ${o[1]}`).join('; ')||'none'}\nDocuments we already asked for: ${waiting.join(', ')||'none'}\nFacts from their documents: ${JSON.stringify(facts).slice(0,14000)}\n\n<explanation>\n${text}\n</explanation>`}]})});
    const j=await r.json().catch(()=>null);if(r.ok&&j?.stop_reason==='end_turn')got=JSON.parse((j.content||[]).filter((x:any)=>x.type==='text').map((x:any)=>x.text).join(''));else console.error('explain',r.status,j?.error?.type);}catch(e){console.error('explain',(e as Error)?.name);}
  }
  out=decide(got||{result:'specialist',why:'The automatic reader was not available, so nobody has read this yet.'},{kind,codes,again});
  if(!test){const e=await db.from('prephub_workflow_events').insert({lead_id:lead.data.id,event_key:'explain:'+crypto.randomUUID(),event_type:'prephub_explained',data:{key,question,text,result:out.v,why:out.why,by_owner:owner}});if(e.error)throw e.error;
   if(out.v==='specialist'&&!owner&&!await tell(lead.data,{key,question},text,out.why))throw new Problem('We couldn’t send that to a specialist right now. Call 1-833-302-8953 and we’ll help.',503);}
  return reply(out);
 }catch(e){if(e instanceof Problem)return reply({error:e.message},e.code);console.error('explain',(e as any)?.code||(e as Error)?.name);return reply({error:'We couldn’t read that right now. Try again.'},500);}
});
