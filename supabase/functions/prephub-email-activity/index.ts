import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.112.3";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const headers={"Access-Control-Allow-Origin":"https://www.dpahelpcenter.com","Access-Control-Allow-Methods":"GET,POST,OPTIONS",
 "Access-Control-Allow-Headers":"content-type","Cache-Control":"private, no-store"};
const pixel=Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"),c=>c.charCodeAt(0));

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(!["GET","POST"].includes(req.method))return new Response(null,{status:405,headers});
 const token=new URL(req.url).searchParams.get("id")||"";
 if(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(token)){
  const result=await db.rpc("prephub_observe_email_activity",{p_token:token,p_kind:req.method==="GET"?"open":"click"});
  if(result.error)console.warn("PREPHUB email activity could not be recorded");
 }
 return req.method==="GET"?new Response(pixel,{headers:{...headers,"Content-Type":"image/gif"}}):new Response(null,{status:204,headers});
});
