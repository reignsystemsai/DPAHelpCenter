(() => {
  const api="https://fklchtsxahepzfzgcqdp.supabase.co";
  const key="sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk";
  const status=document.querySelector("#video-status");
  const signIn=document.querySelector("#video-sign-in");
  const choice=document.querySelector("#video-choice");
  const player=document.querySelector("#video-player");
  const client=window.supabase?.createClient(api,key,{auth:{storageKey:"dpa-prephub-auth-v2"}});
  let session;
  async function request(action,fields={}) {
    const res=await fetch(api+"/functions/v1/prephub-application",{method:"POST",cache:"no-store",credentials:"omit",
      headers:{"Content-Type":"application/json",apikey:key,...(session?{Authorization:"Bearer "+session.access_token}:{})},
      body:JSON.stringify({action,...fields})});
    const payload=await res.json();
    if(!res.ok)throw Error(payload.error||"Getting Started is unavailable.");
    return payload;
  }
  async function play(leadId) {
    const {webinar,room}=await request("sms_video_player",{leadId});
    if(!/^[0-9a-f-]{36}$/i.test(webinar)||typeof room!=="string"||!room)throw Error("This video is unavailable.");
    player.src="/webinar/"+encodeURIComponent(webinar)+"#room="+encodeURIComponent(room);
    player.hidden=false;choice.hidden=true;status.textContent="";
  }
  signIn.addEventListener("submit",async event=>{
    event.preventDefault();event.submitter.disabled=true;
    try{
      await request("resume_link",{email:new FormData(signIn).get("email"),returnTo:"video"});
      status.textContent="Check your email for a secure sign-in link.";
    }catch(error){status.textContent=error.message;}
    finally{event.submitter.disabled=false;}
  });
  choice.addEventListener("submit",event=>{
    event.preventDefault();
    play(new FormData(choice).get("lead")).catch(error=>{status.textContent=error.message;});
  });
  (async()=>{
    if(!client)throw Error("Sign-in is temporarily unavailable.");
    const auth=new URLSearchParams(location.hash.slice(1)).get("application_token");
    if(auth){
      history.replaceState(null,"",location.pathname);
      const verified=await client.auth.verifyOtp({token_hash:auth,type:"email"});
      session=verified.data?.session;
    }else session=(await client.auth.getSession()).data.session;
    if(!session){status.textContent="Sign in to watch and save your progress.";signIn.hidden=false;return;}
    const {leads}=await request("sms_video_options");
    if(!leads.length)throw Error("No PREPHUB plan is linked to this account.");
    if(leads.length===1){await play(leads[0].id);return;}
    leads.forEach(row=>{
      const option=document.createElement("option"); option.value=row.id;
      option.textContent=[row.firstName,row.state,new Date(row.createdAt).toLocaleDateString()].filter(Boolean).join(" · ");
      choice.elements.lead.append(option);
    });
    status.textContent="Choose the plan to record your progress against.";choice.hidden=false;
  })().catch(error=>{status.textContent=error.message;});
})();
