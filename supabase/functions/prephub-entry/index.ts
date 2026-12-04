import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.112.3";

const site="https://www.dpahelpcenter.com";
const cors={"Access-Control-Allow-Origin":site,"Access-Control-Allow-Headers":"content-type",
 "Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store"};
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:cors});

Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(request.method!=="POST")return reply({error:"Use POST"},405);
 try{
  const raw=await request.text();
  if(raw.length>250)return reply({error:"Invalid sign-in request"},400);
  const {token}=JSON.parse(raw);
  if(typeof token!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(token))
   return reply({error:"This sign-in link is invalid."},400);
  const {data:recipient,error}=await db.rpc("prephub_redeem_entry_link",{p_token:token});
  if(error)return reply({error:"Sign-in is temporarily unavailable."},503);
  if(!recipient)return reply({error:"This sign-in link expired or was already used."},404);
  const generated=await db.auth.admin.generateLink({type:"magiclink",email:recipient.email});
  if(generated.error||!generated.data.properties?.hashed_token)
   return reply({error:"Could not open your account. Request a fresh link."},503);
  return reply({otp:generated.data.properties.hashed_token,lead_id:recipient.lead_id,destination:recipient.destination});
 }catch{return reply({error:"Could not open your account."},503);}
});
