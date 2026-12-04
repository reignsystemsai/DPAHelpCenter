const status=document.querySelector("#status");
const form=document.querySelector("form");
const button=form.querySelector("button");
const token=location.hash.slice(1);
const endpoint=new URL("https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-self-audit");
endpoint.searchParams.set("consent",token);

async function load(signed=false){
  const response=await fetch(endpoint,signed?{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({agree:"YES"})
  }:{});
  const profile=await response.json();
  if(!response.ok)throw Error(profile.error||"Call preferences are temporarily unavailable.");
  if(profile.signed){
    status.textContent="Your written permission for Daisy to call is recorded. You can ask us to stop at any time.";
    form.hidden=true;
    return;
  }
  document.querySelector("#phone").textContent=profile.phone;
  document.querySelector("#disclosure").textContent=profile.disclosure;
  status.textContent="Review the disclosure below to choose whether you want Daisy to call.";
  form.hidden=false;
}

form.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!form.reportValidity())return;
  button.disabled=true;
  try{await load(true);}
  catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
});

load().catch(error=>{status.textContent=error.message;});
