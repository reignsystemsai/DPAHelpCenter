import {renderPasswordEmail} from "../../../manager/dpa-password-email.mjs";
import {renderDpaAccessEmail} from "../../../manager/dpa-email-brand.mjs";
import {dpaEmailPublisher} from "../_shared/dpa-email-publisher.ts";
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
const sessionId=(jwt:string)=>{try{return JSON.parse(atob(jwt.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).session_id||null;}catch{return null;}};
const origins=new Set(['https://dpa-prephub-credit-staging.reign-ai-sys-8696.chatgpt.site','https://www.dpahelpcenter.com','https://dpahelpcenter.com']);
let modelCheck:{checked_at:number;accepted:boolean;status:number}|null=null;
const plans={self:{title:'Instant Credit Prep Plan',price_cents:4997},review:{title:'Credit Review + Plan',price_cents:9700},full:{title:'First-Time Homebuyer Credit Pathway',price_cents:24900},sweep:{title:'Credit Sweep + Tradeline Assessment',price_cents:59900}};
const clean=(v:unknown,n=1000)=>typeof v==='string'?v.trim().slice(0,n):'';
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
// Saving a password signs the account out everywhere, this browser included. Sign this one back in with it.
async function fresh(email:string,password:string){const auth=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{auth:{persistSession:false}});
 const {data,error}=await auth.auth.signInWithPassword({email,password});if(error||!data.session){console.error('password sign-in after save',error?.code);return null;}return {access_token:data.session.access_token,refresh_token:data.session.refresh_token};}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';const preview=origin==='http://terminal.local:4173';
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':(origins.has(origin)||preview)?origin:'https://www.dpahelpcenter.com','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&!origins.has(origin)&&!preview)return reply({error:'Origin not allowed'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'POST required'},405);
 try{
  const raw=await req.text();if(raw.length>180000)return reply({error:'Request too large'},413);const body=JSON.parse(raw);const action=clean(body.action,40);
  if(action==='capabilities'){
   const key=Deno.env.get('OPENAI_API_KEY'),model=Deno.env.get('PREPHUB_AI_MODEL')||'gpt-4.1-mini';
   if(body.verify_ai===true&&key&&(!modelCheck||Date.now()-modelCheck.checked_at>600000)){
    try{const checked=await fetch('https://api.openai.com/v1/models/'+encodeURIComponent(model),{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(10000)});modelCheck={checked_at:Date.now(),accepted:checked.ok,status:checked.status};await checked.body?.cancel();}catch{modelCheck={checked_at:Date.now(),accepted:false,status:0};}
   }
   return reply({ai_configured:!!key,email_configured:!!Deno.env.get('RESEND_API_KEY'),...(body.verify_ai===true?{model,model_access_verified:modelCheck?.accepted||false,model_check_status:modelCheck?.status||0}:{})});
  }
  if(preview)return reply({error:'Use your signed-in PrepHub account for private actions'},403);
  if(action==='send_login'||action==='send_reset'){
   const reset=action==='send_reset';
   const email=clean(body.email,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return reply({error:'Enter a valid email'},400);
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email)))).map(b=>b.toString(16).padStart(2,'0')).join('');
   const limit=await db.rpc('reserve_workbook_login',{p_email_hash:hash});if(limit.error)throw limit.error;if(!limit.data)return reply({error:'Please wait before requesting another sign-in code'},429);
   const lead=await db.from('prephub_leads').select('id,first_name,zip').ilike('email',email).order('created_at',{ascending:false}).limit(1).maybeSingle();if(lead.error)throw lead.error;
   const generic={message:reset?'If this email has a PREPHUB, a link has been sent.':'If this email has a PrepHub profile, a sign-in code has been sent.'};if(!lead.data){const invited=await db.from('prephub_shares').select('id').eq('email',email).neq('status','off').limit(1).maybeSingle();if(invited.error)throw invited.error;if(!invited.data)return reply(generic);}
   const key=Deno.env.get('RESEND_API_KEY');if(!key)return reply({error:'Email sign-in is temporarily unavailable'},503);
   const link=await db.auth.admin.generateLink({type:'magiclink',email});if(link.error||!link.data.properties?.email_otp)return reply({error:'Sign-in is temporarily unavailable'},503);
   const code=link.data.properties.email_otp;
   const publisher=await dpaEmailPublisher(db,email);
   // The button opens the code box for this email. It never carries the code, so a forwarded or scanned link can't sign anyone in.
   const inviteId=/^[0-9a-f-]{36}$/i.test(clean(body.invite,40))?clean(body.invite,40):'',invite=inviteId?'?invite='+inviteId:'';
   const realtor=!!inviteId&&!!(await db.from('prephub_shares').select('id').eq('id',inviteId).eq('email',email).eq('role','agent').neq('status','off').maybeSingle()).data;
   const box='https://www.dpahelpcenter.com/prephub/'+invite+'#code='+btoa(String.fromCharCode(...new TextEncoder().encode(email))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
   // The reset key sits after the #, so it never reaches a server log, and opening the link alone changes nothing.
   if(reset){
    const key2=link.data.properties.hashed_token,url='https://www.dpahelpcenter.com/prephub/#reset='+key2+'.'+box.split('#code=')[1],
     note=renderPasswordEmail({...publisher,firstName:lead.data?.first_name,florida:/^3[234]/.test(String(lead.data?.zip||'')),url});
    const mail=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({from:'DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>',to:[email],subject:note.subject,html:note.html,text:note.text})});
    if(!mail.ok)return reply({error:'The link could not be sent. Please try again later.'},503);return reply(generic);
   }
   const sent=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({from:'DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>',to:[email],subject:`${code} is your PREPHUB sign-in code`,html:renderDpaAccessEmail("workbook-code",{...publisher,code,realtor,accessUrl:box}),text:`Your PREPHUB sign-in code is ${code}.\n\nCopy it, then enter it here: ${box}\n\nUse it only in PREPHUB. Do not share it with anyone.`})});if(!sent.ok)return reply({error:'The code could not be sent. Please try again later.'},503);return reply(generic);
  }
  if(action==='reset_password'){
   const password=typeof body.password==='string'?body.password:'';if(password.length<8||new TextEncoder().encode(password).length>72)return reply({error:'Use 8 to 72 characters.'},400);
   const auth=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{auth:{persistSession:false}});
   const opened=await auth.auth.verifyOtp({token_hash:clean(body.key,200),type:'email'});
   if(opened.error||!opened.data.session)return reply({error:'That link doesn’t work anymore. Ask for a new one.'},401);
   const s=opened.data.session,proved=await db.rpc('prephub_email_proved',{p_email:s.user.email,p_keep:sessionId(s.access_token)});if(proved.error)throw proved.error;
   const done=await db.auth.admin.updateUserById(s.user.id,{password,user_metadata:{...s.user.user_metadata,pw:true}});
   const claim=await db.from('prephub_leads').update({user_id:s.user.id,claimed_at:new Date().toISOString()}).ilike('email',s.user.email!).is('user_id',null);if(claim.error)throw claim.error;
   // The link is used up now. If the password was turned down, they still get in and can try again from PREPHUB.
   if(done.error)return reply({saved:false,session:{access_token:s.access_token,refresh_token:s.refresh_token}});
   return reply({saved:true,session:await fresh(s.user.email!,password)});
  }
  if(action==='set_password'){
   const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,''),who=token?await db.auth.getUser(token):null;if(!who?.data.user)return reply({error:'Sign in again, then create your password.'},401);
   const password=typeof body.password==='string'?body.password:'';if(password.length<8||new TextEncoder().encode(password).length>72)return reply({error:'Use 8 to 72 characters.'},400);
   const done=await db.auth.admin.updateUserById(who.data.user.id,{password,user_metadata:{...who.data.user.user_metadata,pw:true}});
   if(done.error)return reply({error:(done.error as any).code==='weak_password'?'That one is too easy to guess. Try a longer one.':'We couldn’t save that. Try again.'},(done.error as any).code==='weak_password'?400:503);
   return reply({saved:true,session:await fresh(who.data.user.email!,password)});
  }
  if(action==='verify_login'){
   const auth=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{auth:{persistSession:false}});
   const verified=await auth.auth.verifyOtp({email:clean(body.email,254).toLowerCase(),token:clean(body.code,12),type:'email'});
   if(verified.error||!verified.data.session)return reply({error:'That code could not be verified'},401);
   const session=verified.data.session;
   const proved=await db.rpc('prephub_email_proved',{p_email:session.user.email,p_keep:sessionId(session.access_token)});if(proved.error)throw proved.error;
   const claim=await db.from('prephub_leads').update({user_id:session.user.id,claimed_at:new Date().toISOString()}).ilike('email',session.user.email!).is('user_id',null);if(claim.error)throw claim.error;
   return reply({session:{access_token:session.access_token,refresh_token:session.refresh_token,expires_at:session.expires_at,user:{id:session.user.id}}});
  }
  return reply({error:'Unsupported sign-in action'},400);
 }catch(_error){return reply({error:'Sign-in could not be completed right now.'},500);}
});
