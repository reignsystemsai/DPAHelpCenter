import {createClient} from 'npm:@supabase/supabase-js@2.112.3';
Deno.serve(async req=>{
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'https://www.dpahelpcenter.com','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS'};
 const reply=(body:any,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'POST required'},405);
 try{
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
 const {data:auth,error}=await db.auth.getUser(token);if(error||!auth.user)return reply({error:'Sign in to Network Manager'},401);
 const member=await db.from('manager_members').select('active').eq('user_id',auth.user.id).maybeSingle();if(member.error)throw member.error;if(!member.data?.active)return reply({error:'Manager access required'},403);
 const evidence=await db.rpc('prephub_manager_engagement');
 if(evidence.error)throw evidence.error;
 return reply({leads:evidence.data});
 }catch(error){console.error('PrepHub engagement load failed');return reply({error:'Engagement activity could not be loaded.'},500);}
});
