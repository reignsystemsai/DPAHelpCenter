// Who is on a PREPHUB: the buyer, who they're buying with, and their realtor. Invites go out by email; everyone signs in with their own 8-digit code.
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { adminId, adminLead, adminNote } from '../_shared/prephub-admin.ts';
import { renderDpaEmail, escapeDpaEmail } from '../../../manager/dpa-email-brand.mjs';
import { dpaEmailPublisher } from '../_shared/dpa-email-publisher.ts';
import { clientRow, realtorInvite } from './realtor.mjs';
import { bookingMail } from './booking.mjs';

const origins=new Set(['https://www.dpahelpcenter.com','https://dpahelpcenter.com']);
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const clean=(x:unknown,n=100)=>typeof x==='string'?x.replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,n):'';
const uuid=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
class Problem extends Error{constructor(message:string,public code=400){super(message);}}
const must=(r:any)=>{if(r.error){console.error('prephub-team',r.error.code);throw new Problem('We couldn’t do that right now. Try again.',503);}return r.data;};
const SHARE='id,lead_id,owner_id,role,see,name,email,status,member_id,sent_at';
const LEAD='id,lead_id,first_name,last_name,email,city,zip,home_price,credit_score,household_income,employment_history,tax_return_history,current_readiness_score,assessment,nurture_track';
const nameOf=(l:any)=>[l?.first_name,l?.last_name].filter(Boolean).join(' ')||'A client';
async function ownLead(uid:string,ref:unknown){let q=db.from('prephub_leads').select(LEAD).eq('user_id',uid);if(typeof ref==='string'&&ref)q=q.eq('lead_id',ref.slice(0,100));return must(await q.order('created_at',{ascending:false}).limit(1).maybeSingle());}
// The client's own share rows. Only the client can change who is on their PREPHUB.
async function mine(uid:string,lead:any,role:unknown){if(role!=='co'&&role!=='agent')throw new Problem('Choose who to change.');return must(await db.from('prephub_shares').select(SHARE).eq('lead_id',lead.id).eq('owner_id',uid).eq('role',role).neq('status','off').maybeSingle());}
async function crew(lead:any,ownerId:string){
 const shares=must(await db.from('prephub_shares').select(SHARE).eq('lead_id',lead.id).neq('status','off'));
 const ids=[ownerId,...shares.map((s:any)=>s.member_id).filter(Boolean)],photos=must(await db.from('prephub_profiles').select('user_id,photo').in('user_id',ids)),pic=(id:string)=>photos.find((p:any)=>p.user_id===id)?.photo||'';
 const one=(role:string)=>{const s=shares.find((x:any)=>x.role===role);return s?{name:s.name,to:s.email,on:s.status==='on',see:s.see,photo:s.member_id?pic(s.member_id):''}:null;};
 const next=shares.some((s:any)=>s.role==='agent'&&s.status==='on')?must(await db.rpc('client_bookings',{p_lead:lead.id}))||[]:[];
 return {owner:nameOf(lead),photo:pic(ownerId),co:one('co'),agent:one('agent'),next};
}
async function send(share:any,lead:any){
 const key=Deno.env.get('RESEND_API_KEY');if(!key)throw new Problem('Invites are not available right now.',503);
 const from=nameOf(lead),first=lead.first_name||from,co=share.role==='co',link='https://www.dpahelpcenter.com/prephub/?invite='+share.id,e=escapeDpaEmail;
 const m=co?{eyebrow:'YOU’RE INVITED',title:`${first} wants to get ready for a home with you.`,preheader:'Sign in with an 8-digit code. No password.',subject:`${first} invited you to their PREPHUB`,button:'Join '+first,
  bodyHtml:`<p>Hi ${e(share.name.split(' ')[0])},</p><p>${e(from)} is getting ready to buy a home with PREPHUB and wants to do it with you. You’ll both see the same plan and work on it together.</p><p>You get your own login. Tap the button, and we’ll send you an 8-digit code. No password.</p>`,text:`${from} invited you to their PREPHUB. Join here: `}
  :realtorInvite({first,from,name:share.name,esc:e});
 const html=renderDpaEmail({...await dpaEmailPublisher(db,share.email),eyebrow:m.eyebrow,title:m.title,preheader:m.preheader,bodyHtml:m.bodyHtml,actions:[{label:m.button,url:link}]})+`<p style="font:12px Arial,sans-serif;color:#5B6A8E;text-align:center">If you don’t know ${e(from)}, you can ignore this email.</p>`;
 const r=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({from:'DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>',to:[share.email],reply_to:'info@dpahelpcenter.com',subject:m.subject,html,text:`${m.text}${link}\n\nWe’ll email you an 8-digit code to sign in.\n\nIf you don’t know ${from}, you can ignore this email.`})});
 if(!r.ok){console.error('prephub-team email',r.status);throw new Problem('We couldn’t send that email. Check the address and try again.',502);}
 must(await db.from('prephub_shares').update({sent_at:new Date().toISOString()}).eq('id',share.id));
}
// Booking is for RealtorLeve subscribers only. The database checks it every time; 402 tells the page to offer the subscription.
const booked=(r:any)=>{const d=must(r);if(d?.error==='subscribe')throw new Problem('Booking comes with a RealtorLeve subscription.',402);if(!d||d.error)throw new Problem(d?.error||'We couldn’t book that. Try again.');return d;};
async function tell(id:string,who:string[],canceled=false){const key=Deno.env.get('RESEND_API_KEY'),b=must(await db.rpc('realtor_booking',{p_id:id}));if(!key||!b)return false;let all=true;
 for(const to of who){const addr=to==='client'?b.client_email:b.realtor_email;if(!addr){all=false;continue;}try{const m=bookingMail(b,to,canceled,escapeDpaEmail),html=renderDpaEmail({...await dpaEmailPublisher(db,addr),eyebrow:m.eyebrow,title:m.title,preheader:m.preheader,bodyHtml:m.bodyHtml,actions:[{label:m.button,url:m.url}]});
  const r=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':`realtor-booking-${id}-${to}-${canceled?'off':'on'}`},body:JSON.stringify({from:'DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>',to:[addr],reply_to:'info@dpahelpcenter.com',subject:m.subject,html,text:m.text})});if(!r.ok)throw Error(String(r.status));}catch(x){all=false;console.error('realtor booking email',to,(x as Error).message);}}
 return all;}
const slot=(b:any)=>{const day=clean(b.day,10),time=clean(b.time,5);if(!/^\d{4}-\d\d-\d\d$/.test(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw new Problem('Choose a day and a time.');return {p_kind:clean(b.kind,10),p_day:day,p_time:time,p_place:clean(b.place,160)};};
const month=(b:any)=>{const from=clean(b.from,10),d=new Date(from+'T00:00:00Z');if(!/^\d{4}-\d\d-01$/.test(from)||isNaN(+d))throw new Problem('Choose a month.');d.setUTCMonth(d.getUTCMonth()+1);return {p_from:from,p_to:d.toISOString().slice(0,10)};};
async function clientShare(uid:string,id:unknown){if(!uuid(id))throw new Problem('Choose a client.');const s=must(await db.from('prephub_shares').select(SHARE).eq('id',id).eq('member_id',uid).eq('role','agent').eq('status','on').maybeSingle());if(!s)throw new Problem('This client isn’t sharing with you anymore.',403);return s;}

Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin')||'',headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':origins.has(origin)?origin:'https://www.dpahelpcenter.com','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&!origins.has(origin))return reply({error:'This origin is not allowed.'},403);
 if(req.method==='OPTIONS')return new Response('ok',{headers});if(req.method!=='POST')return reply({error:'Use POST.'},405);
 try{
  const raw=await req.text();if(raw.length>130000)throw new Problem('That’s too large.');let body:any;try{body=JSON.parse(raw);}catch{throw new Problem('Invalid request.');}
  const action=clean(body.action,30);
  // The sign-in page greets an invited person by name. The id is a random secret from their email.
  if(action==='peek'){if(!uuid(body.invite))return reply({});const s=must(await db.from('prephub_shares').select('role,email,name,status,lead:prephub_leads(first_name)').eq('id',body.invite).neq('status','off').maybeSingle());return reply(s?{from:s.lead?.first_name||'Your client',role:s.role,email:s.email}:{gone:true});}
  const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,''),auth=await db.auth.getUser(token);if(auth.error||!auth.data.user?.email)throw new Problem('Sign in to continue.',401);
  const uid=auth.data.user.id,email=auth.data.user.email!.toLowerCase();
  if(action==='me'){
   const own=await ownLead(uid,null);
   // Joining takes the invite from their email. Someone with no PREPHUB of their own is only here because they were invited.
   let wanted=must(await db.from('prephub_shares').select(SHARE).eq('email',email).eq('status','invited'));if(own)wanted=wanted.filter((s:any)=>s.id===body.invite);
   for(const s of wanted)if(s.owner_id!==uid)must(await db.from('prephub_shares').update({status:'on',member_id:uid,accepted_at:new Date().toISOString()}).eq('id',s.id).eq('status','invited'));
   // A realtor who came in through a client is on RealtorLeve's list too.
   const re=wanted.find((s:any)=>s.role==='agent'&&s.owner_id!==uid);if(re){const on=must(await db.from('realtorleve_applications').select('id').eq('email',email).limit(1));if(!on?.length){const [f,...l]=String(re.name||'').trim().split(/\s+/);must(await db.from('realtorleve_applications').insert({first_name:f||'Realtor',last_name:l.join(' '),email,status:'client invite'}));}}
   const list=must(await db.from('prephub_shares').select('id,role,see,lead:prephub_leads(first_name,last_name)').eq('member_id',uid).eq('status','on').order('accepted_at'));
   return reply({own:!!own,shares:list.map((s:any)=>({id:s.id,role:s.role,see:s.see,name:nameOf(s.lead)}))});
  }
  if(action==='photo'){const p=body.photo===null?null:typeof body.photo==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(body.photo)&&body.photo.length<=90000?body.photo:undefined;if(p===undefined)throw new Problem('Choose a smaller picture.');must(await db.from('prephub_profiles').upsert({user_id:uid,photo:p,updated_at:new Date().toISOString()}));return reply({saved:true});}
  if(action==='open'&&adminId(body.share)){ // the owner, from the Manager
   const lead=await adminLead(db,uid,body.share,LEAD+',user_id');if(!lead)throw new Problem('You don’t have access to this PREPHUB.',403);await adminNote(db,uid,lead.id,'admin_open');const {user_id:owner,...rest}=lead;
   return reply({lead:rest,signed_in:!!owner,crew:owner?await crew(lead,owner):{owner:nameOf(lead),photo:'',co:null,agent:null}});
  }
  if(['realtor_desk','realtor_desk_book','realtor_desk_cancel'].includes(action)){ // the owner, from the Manager: put this client on their realtor's calendar
   const lead=await adminLead(db,uid,body.share,'id,first_name');if(!lead)throw new Problem('You don’t have access to this client.',403);
   const s=must(await db.from('prephub_shares').select(SHARE).eq('lead_id',lead.id).eq('role','agent').eq('status','on').maybeSingle());if(!s)return reply({realtor:null});
   if(action==='realtor_desk'){const c:any=must(await db.rpc('realtor_calendar',{p_email:s.email,...month(body)}));return reply({realtor:s.name,member:!!c?.member,hours:c?.hours||[],items:(c?.items||[]).map((x:any)=>({day:x.day,t:x.t,kind:x.kind,place:x.share===s.id?x.place:'',n:x.share===s.id?x.n:'Busy',id:x.share===s.id?x.id:null}))});}
   if(action==='realtor_desk_book'){const d=booked(await db.rpc('realtor_book',{p_share:s.id,p_by:'dpa',...slot(body)}));await adminNote(db,uid,lead.id,'realtor_booked',{booking:d.id});return reply({saved:true,told:await tell(d.id,['client','realtor'])});}
   if(!uuid(body.id))throw new Problem('Choose a booking.');const d=booked(await db.rpc('realtor_unbook',{p_id:body.id,p_email:null,p_lead:lead.id}));await adminNote(db,uid,lead.id,'realtor_booking_canceled',{booking:d.id});return reply({saved:true,told:await tell(d.id,['client','realtor'],true)});
  }
  if(action==='open'){ // the person they're buying with opens the shared PREPHUB
   if(!uuid(body.share))throw new Problem('Choose a PREPHUB.');const s=must(await db.from('prephub_shares').select(SHARE).eq('id',body.share).eq('member_id',uid).eq('role','co').eq('status','on').maybeSingle());if(!s)throw new Problem('You don’t have access to this PREPHUB anymore.',403);
   const lead=must(await db.from('prephub_leads').select(LEAD).eq('id',s.lead_id).single());return reply({lead,crew:await crew(lead,s.owner_id)});
  }
  if(action==='leave'){if(!uuid(body.share))throw new Problem('Choose a PREPHUB.');must(await db.from('prephub_shares').update({status:'off',ended_at:new Date().toISOString()}).eq('id',body.share).eq('member_id',uid));return reply({saved:true});}
  // ---- realtor
  if(action==='clients'){
   const list=must(await db.from('prephub_shares').select('id,see,name,accepted_at,lead:prephub_leads(id,first_name,last_name,email,phone,city,zip,home_price,estimated_dpa,credit_score,household_income,employment_history,tax_return_history,assessment,created_at,updated_at)').eq('member_id',uid).eq('role','agent').eq('status','on').order('accepted_at',{ascending:false}).limit(300));
   const ids=list.map((s:any)=>s.lead.id),[books,stages]:any=ids.length?await Promise.all([db.from('prephub_credit_workbooks').select('lead_id,updated_at,ci:content->credit_inputs,p2:content->prephub2').in('lead_id',ids).then(must),db.rpc('prephub_realtor_stages',{p_leads:ids}).then(must)]):[[],{}],live:any=must(await db.rpc('prephub_realtor_activity',{p_leads:ids,p_email:email}));
   const me=must(await db.from('prephub_profiles').select('photo').eq('user_id',uid).maybeSingle());
   return reply({photo:me?.photo||'',name:list[0]?.name||'',member:!!live?.member,next:live?.next||[],clients:list.map((s:any)=>clientRow(s,books.find((b:any)=>b.lead_id===s.lead.id),stages?.[s.lead.id],live?.clients?.[s.lead.id]))});
  }
  if(action==='calendar'){const c:any=must(await db.rpc('realtor_calendar',{p_email:email,...month(body)}));if(!c?.member)throw new Problem('Your calendar comes with a RealtorLeve subscription.',402);return reply(c);}
  if(action==='book'){const s=await clientShare(uid,body.share),d=booked(await db.rpc('realtor_book',{p_share:s.id,p_by:'realtor',...slot(body)}));return reply({saved:true,told:await tell(d.id,['client'])});}
  if(action==='unbook'){if(!uuid(body.id))throw new Problem('Choose a booking.');const d=booked(await db.rpc('realtor_unbook',{p_id:body.id,p_email:email,p_lead:null}));return reply({saved:true,told:await tell(d.id,['client'],true)});}
  if(action==='client_docs'||action==='client_file'){
   const s=await clientShare(uid,body.share);if(s.see!=='docs')throw new Problem('This client keeps their documents private.',403);
   if(action==='client_docs'){const [files,ws]=await Promise.all([db.from('prephub_documents').select('id,person_id,category,slot_id,filename,saved_at').eq('user_id',s.owner_id).eq('lead_id',s.lead_id).eq('state','saved').order('saved_at',{ascending:false}),db.from('prephub_document_workspaces').select('content').eq('user_id',s.owner_id).maybeSingle()]);const c:any=must(ws)?.content;
    return reply({files:must(files).map((f:any)=>({id:f.id,name:f.filename,at:f.saved_at,t:c?.people?.find((p:any)=>p.id===f.person_id)?.slots?.[f.category]?.find((x:any)=>x.id===f.slot_id)?.label||'Document'}))});}
   if(!uuid(body.id))throw new Problem('Choose a document.');const f=must(await db.from('prephub_documents').select('storage_path').eq('id',body.id).eq('user_id',s.owner_id).eq('lead_id',s.lead_id).eq('state','saved').maybeSingle());if(!f)throw new Problem('That document isn’t there anymore.',404);
   const u=must(await db.storage.from('prephub-documents').createSignedUrl(f.storage_path,120));return reply({url:u.signedUrl});
  }
  // ---- the client manages their own team
  const lead=await ownLead(uid,body.lead_id);if(!lead)throw new Problem('No PREPHUB is connected to this account.',404);
  if(action==='team')return reply(await crew(lead,uid));
  if(action==='invite'){
   const role=body.role,name=clean(body.name,60),to=clean(body.email,254).toLowerCase(),see=role==='agent'&&body.see==='docs'?'docs':'score';
   if(await mine(uid,lead,role))throw new Problem('Someone is already there. Take them off first.',409);
   if(!name||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to))throw new Problem('Add their name and a working email.');if(to===email)throw new Problem('That’s your own email. Use theirs, so they get their own login.');
   const day=await db.from('prephub_shares').select('id',{count:'exact',head:true}).eq('owner_id',uid).gte('created_at',new Date(Date.now()-864e5).toISOString());must(day);if((day.count||0)>=8)throw new Problem('That’s a lot of invites for one day. Try again tomorrow.',429);
   const share=must(await db.from('prephub_shares').insert({lead_id:lead.id,owner_id:uid,role,see,name,email:to}).select(SHARE).single());
   try{await send(share,lead);}catch(x){await db.from('prephub_shares').update({status:'off',ended_at:new Date().toISOString()}).eq('id',share.id);throw x;}
   return reply(await crew(lead,uid));
  }
  if(action==='again'||action==='see'||action==='off'){
   const s=await mine(uid,lead,body.role);if(!s)throw new Problem('They’re not on your PREPHUB.',404);
   if(action==='again'){if(s.status!=='invited')throw new Problem('They already joined.');if(s.sent_at&&Date.now()-Date.parse(s.sent_at)<60000)throw new Problem('We just sent it. Wait a minute, then try again.',429);await send(s,lead);}
   if(action==='see')must(await db.from('prephub_shares').update({see:body.see==='docs'?'docs':'score'}).eq('id',s.id));
   if(action==='off')must(await db.from('prephub_shares').update({status:'off',ended_at:new Date().toISOString()}).eq('id',s.id));
   return reply(await crew(lead,uid));
  }
  throw new Problem('Unsupported action.');
 }catch(x){if(x instanceof Problem)return reply({error:x.message},x.code);console.error('prephub-team',x instanceof Error?x.message:'error');return reply({error:'We couldn’t do that right now. Try again.'},500);}
});
