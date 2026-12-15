export async function emailActivity(db:any,leadId:string){
 const {data:token,error}=await db.rpc("prephub_make_email_activity",{p_lead:leadId});
 if(error||!token)throw Error("Could not initiate email activity measurement");
 const pixel=Deno.env.get("SUPABASE_URL")+"/functions/v1/prephub-email-activity?id="+encodeURIComponent(token);
 return {
  link(raw:string){
   const url=new URL(raw);
   const personalEntry=url.pathname==="/prephub/open.html"||
     (url.pathname==="/application/"&&url.hash.startsWith("#entry="));
   if(url.origin==="https://www.dpahelpcenter.com"&&personalEntry)
    url.searchParams.set("touch",token);
   return url.href;
  },
  html(raw:string){return raw+'<img src="'+pixel+'" width="1" height="1" alt="" style="display:block;border:0" />';},
  async bind(providerId:string){
   const bound=await db.rpc("prephub_bind_email_activity",{p_token:token,p_message:providerId});
   if(bound.error)console.warn("PREPHUB email activity could not be linked");
  }
 };
}
