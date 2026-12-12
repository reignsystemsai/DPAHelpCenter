import {createClient} from "npm:@supabase/supabase-js@2.112.3";
const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});

Deno.serve(async (request) => {
  if(request.method!=="POST")return Response.json({error:"Use POST"},{status:405});
  try {
    const secret = Deno.env.get("DOT_IG_WORKER_SECRET");
    const header = request.headers.get("x-worker-secret") ?? "";
    let difference = (secret?.length ?? 0) ^ header.length;
    if(secret) for(let i=0;i<secret.length;i++) difference|=secret.charCodeAt(i)^(header.charCodeAt(i)||0);
    if(!secret || difference) {
      const {data,error}=await db.auth.getUser((request.headers.get("authorization")??"").replace(/^Bearer /i,""));
      if(error||!data.user)return Response.json({error:"Sign in"},{status:401});
      const member=await db.from("manager_members").select("role").eq("user_id",data.user.id).eq("active",true).maybeSingle();
      if(member.error||member.data?.role!=="owner")return Response.json({error:"Owner access required"},{status:403});
      const queue=await db.rpc("dot_contact_review_queue");
      if(queue.error)throw queue.error;
      return Response.json({review:queue.data});
    }
    const key=Deno.env.get("DOT_IG_MANYCHAT_APP_KEY");
    const trigger=Deno.env.get("DOT_IG_MANYCHAT_TRIGGER");
    if(Deno.env.get("DOT_IG_PROACTIVE_ENABLED")!=="true"||!key||!trigger)return Response.json({sending:false});
    const claim=await db.rpc("dot_claim_due_contact_event");
    if(claim.error)throw claim.error;
    if(!claim.data)return Response.json({claimed:false});
    const response=await fetch("https://hooks.manychat.com/apps/wh",{method:"POST",headers:{
      authorization:"Bearer "+key,"content-type":"application/json",
    },body:JSON.stringify({version:1,subscriber_id:Number(claim.data.contact_id),trigger_name:trigger}),
      signal:AbortSignal.timeout(6000)}).catch(()=>null);
    if(!response?.ok)await db.rpc("dot_fail_contact_event",{p_event:claim.data.id});
    return Response.json({accepted:response?.ok===true});
  }catch{
    return Response.json({error:"Dot event processing failed"},{status:503});
  }
});
