const section=document.querySelector("#daisy-guidance-patches");
const list=section.querySelector("[data-guidance-list]");
const status=section.querySelector("[data-guidance-status]");
const fields=[["goal","Goal"],["applies_when","When it applies"],["signals","Signals to look for"],["actions","What Daisy should do"],["exit_rules","When to move on or end"]];

function make(tag,text){
 const element=document.createElement(tag);
 if(text)element.textContent=text;
 return element;
}

function patchForm(record){
 const panel=make("details");
 panel.append(make("summary",record.title+" · v"+record.version));
 const form=make("form");
 for(const [field,label] of fields){
  const line=make("label",label);
  const input=make("textarea");
  input.name=field;
  input.rows=field==="actions"?4:2;
  input.value=record[field];
  input.required=true;
  input.style.cssText="display:block;width:100%;box-sizing:border-box;margin:4px 0 12px";
  line.append(input);
  form.append(line);
 }
 const button=make("button","Save patch");
 button.type="submit";
 button.className="secondary";
 const feedback=make("p");
 feedback.setAttribute("role","status");
 form.append(button,feedback);
 form.addEventListener("submit",async event=>{
  event.preventDefault();
  button.disabled=true;
  const update=Object.fromEntries(new FormData(form));
  try{
   const response=await supabaseClient.from("daisy_guidance_patches").update(update)
    .eq("key",record.key).eq("version",record.version).select("version").single();
   if(response.error)throw Error();
   record.version=response.data.version;
   panel.querySelector("summary").textContent=record.title+" · v"+record.version;
   feedback.textContent="Saved. Daisy needs a passing Test Lab run on this revision before it can make real calls.";
  }catch{feedback.textContent="Patch could not be saved. Only an owner can edit, and the version must still match.";}
  finally{button.disabled=false;}
 });
 panel.append(form);
 return panel;
}

async function refresh(){
 status.textContent="Loading guidance patches…";
 const {data,error}=await supabaseClient.from("daisy_guidance_patches").select("*").order("title");
 if(error){status.textContent="Could not load guidance patches.";return;}
 status.textContent=data.length+" situation patches. Existing scripts remain in the library above.";
 list.replaceChildren(...data.map(patchForm));
}

document.querySelector('[data-view="scripts"]').addEventListener("click",refresh);
section.querySelector("button").addEventListener("click",refresh);
