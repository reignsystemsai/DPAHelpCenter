import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.112.3";

const site="https://www.dpahelpcenter.com";
const cors={"Access-Control-Allow-Origin":site,"Access-Control-Allow-Headers":"content-type",
 "Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store"};
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:cors});

async function exchange(token:string,have=""){
 let {data:recipient,error}=await db.rpc("prephub_redeem_entry_link",{p_token:token});
 if(!error&&!recipient)({data:recipient,error}=await db.rpc("prephub_credit_qa_redeem",{p_token:token}));
 if(error)throw Error("Sign-in is temporarily unavailable.");
 if(!recipient)return null;
 // A link from their email proves it is theirs. The no-code link from the website does not, so it is left out.
 const proved=await db.rpc("prephub_email_proved",{p_email:recipient.email,p_token:token,
   p_same:!!have&&(await db.auth.getUser(have)).data.user?.email?.toLowerCase()===String(recipient.email).toLowerCase()});
 if(proved.error)throw Error("Sign-in is temporarily unavailable.");
 const generated=await db.auth.admin.generateLink({type:"magiclink",email:recipient.email});
 if(generated.error||!generated.data.properties?.hashed_token)throw Error("Could not open your account. Request a fresh link.");
 return {otp:generated.data.properties.hashed_token,lead_id:recipient.lead_id,destination:recipient.destination};
}

async function testDoug(request:Request){
 const remote=await db.rpc("prephub_autopilot_secret");
 const expected=String(remote.data||""),supplied=request.headers.get("x-worker-secret")||"";
 let diff=expected.length^supplied.length;
 for(let i=0;i<Math.max(expected.length,supplied.length);i++)diff|=(expected.charCodeAt(i)||0)^(supplied.charCodeAt(i)||0);
 if(remote.error||!expected||diff)return reply({error:"Unauthorized"},401);
 const id="5e318c95-8401-496c-8c91-eeb8e6294060";
 const test=await db.from("prephub_leads").select("id,lead_id,user_id,email").eq("id",id)
   .eq("lead_id","prep-autopilot-test-20261202").eq("email","info@dpahelpcenter.com").maybeSingle();
 if(test.error||!test.data)return reply({error:"The authorized Doug test record is unavailable."},409);
 const qa=await db.rpc("prephub_issue_entry_link",{p_lead:id,p_destination:"prephub"});
 if(qa.error||!qa.data)return reply({error:"Could not issue a test sign-in link."},503);
 const origin=Deno.env.get("SUPABASE_URL")!;
 const verification=await fetch(origin+"/functions/v1/prephub-entry",{method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({token:qa.data}),signal:AbortSignal.timeout(5500)});
 const exchanged=await verification.json();
 if(!verification.ok||!exchanged.otp||exchanged.lead_id!==test.data.lead_id)
   return reply({error:"One-tap token exchange failed.",stage:"exchange"},502);
 const anonKey=Deno.env.get("SUPABASE_ANON_KEY");
 if(!anonKey)return reply({error:"Public Auth verification key unavailable."},503);
 const viewer=createClient(Deno.env.get("SUPABASE_URL")!,anonKey,{auth:{persistSession:false}});
 const login=await viewer.auth.verifyOtp({token_hash:exchanged.otp,type:"email"});
 if(login.error||!login.data.session||login.data.user?.email?.toLowerCase()!=="info@dpahelpcenter.com"||
    test.data.user_id&&login.data.user.id!==test.data.user_id)
   return reply({error:"One-tap authentication did not resolve to the authorized test account.",stage:"auth"},502);
 const claim=await viewer.rpc("claim_prephub_lead",{p_lead_id:exchanged.lead_id});
 if(claim.error){await viewer.auth.signOut({scope:"local"});return reply({error:"Sign-in worked but the test lead could not be linked.",stage:"claim"},502);}
 const profile=await viewer.from("prephub_leads").select("lead_id").eq("id",id).single();
 await viewer.auth.signOut({scope:"local"});
 if(profile.error||profile.data?.lead_id!==test.data.lead_id)return reply({error:"The authenticated PREPHUB profile could not be read.",stage:"profile"},502);

 const prior=await db.from("lead_communications").select("status").eq("lead_id",id).eq("template_key","prephub_qa_one_tap_20261204").limit(1).maybeSingle();
 if(prior.error)return reply({error:"Test receipt lookup failed."},503);
 if(prior.data)return reply({authenticated:true,profile_access:true,email_status:prior.data.status,already_sent:true});
 const resend=Deno.env.get("RESEND_API_KEY");
 if(!resend)return reply({authenticated:true,profile_access:true,error:"Resend credentials unavailable."},503);
 const email=await db.rpc("prephub_issue_entry_link",{p_lead:id,p_destination:"prephub"});
 if(email.error||!email.data)return reply({error:"Could not issue the emailed test link."},503);
 const url=site+"/prephub/open.html#"+email.data;
 const sent=await fetch("https://api.resend.com/emails",{method:"POST",
  headers:{Authorization:"Bearer "+resend,"Content-Type":"application/json","Idempotency-Key":"prephub-one-tap-doug-test-20261204"},
  body:JSON.stringify({from:Deno.env.get("RESEND_FROM_EMAIL")||"DPA Help Center <ready@mail.dpahelpcenter.com>",
   to:["info@dpahelpcenter.com"],subject:"Your PREPHUB one-tap sign-in test",text:"Doug, here is your test link for opening PREPHUB directly: "+url}),
  signal:AbortSignal.timeout(8000)});
 const receipt=await sent.json();
 if(!sent.ok||!receipt.id)return reply({authenticated:true,profile_access:true,error:"Resend did not accept the test email.",provider_status:sent.status},424);
 const write=await db.from("lead_communications").insert({lead_id:id,provider:"resend",provider_message_id:receipt.id,channel:"email",
  direction:"outbound",template_key:"prephub_qa_one_tap_20261204",subject:"Your PREPHUB one-tap sign-in test",status:"sent",metadata:{test:true}});
 if(write.error&&write.error.code!=="23505")return reply({error:"Email accepted but its test receipt could not be saved."},503);
 return reply({authenticated:true,profile_access:true,email_status:"accepted"});
}

Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(request.method!=="POST")return reply({error:"Use POST"},405);
 try{
  if(new URL(request.url).searchParams.get("action")==="test-doug")return await testDoug(request);
  const raw=await request.text();
  if(raw.length>6000)return reply({error:"Invalid sign-in request"},400);
  const {token,have}=JSON.parse(raw);
  if(typeof token!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(token))
   return reply({error:"This sign-in link is invalid."},400);
  const exchanged=await exchange(token,typeof have==="string"?have:"");
  // They have a password now, or the link is too old: send them to sign in with their email filled in.
  if(!exchanged){const {data:who}=await db.rpc("prephub_entry_link_signin",{p_token:token});if(who?.email)return reply({error:"Sign in to open your PREPHUB.",signin:who},409);}
  // Already opened, and there is saved work behind it: they get a code at their own email instead of a form to fill out.
  if(!exchanged){const {data:owner}=await db.rpc("prephub_entry_link_owner",{p_token:token});if(owner?.email)return reply({error:"This sign-in link was already used.",resume:owner},409);}
  return exchanged?reply(exchanged):reply({error:"This sign-in link expired or was already used."},404);
 }catch{return reply({error:"Could not open your account."},503);}
});
